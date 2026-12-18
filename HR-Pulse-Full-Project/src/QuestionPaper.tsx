import {useEffect,useState} from 'react';
import {Printer} from 'lucide-react';
import {SidePanel} from './MasterParts';
import {paperHtml,printPaper,tally,type Paper,type Score} from './questionBank';

/* The question paper of a round (owner, 15 Dec 2026, Question Library "as recommended"): the same paper for every
   candidate of the opening (the server fixes it the first time it is opened), printed first, and the marks written here.
   Below the pass mark the candidate moves on only with a written reason (Recruitment.tsx, server recruitment.mjs). */
type Act=<T,>(input:Record<string,unknown>)=>Promise<T>;
type Who={id:string;name:string;stage:string;version:number;scores?:Record<string,Score>};
export function PaperPanel({openingId,openingNumber,candidate,act,onClose,onSaved}:{openingId:string;openingNumber:string;candidate:Who;act:Act;onClose:()=>void;onSaved:(message:string)=>void}){
 const round=candidate.stage,before=candidate.scores?.[round];
 const[paper,setPaper]=useState<Paper|null>(null),[error,setError]=useState(''),[hindi,setHindi]=useState(false);
 const[marks,setMarks]=useState<(number|null)[]>([]),[note,setNote]=useState(before?.note||''),[busy,setBusy]=useState(false),[blocked,setBlocked]=useState('');
 useEffect(()=>{let live=true;
  act<{paper:Paper}>({action:'paper',openingId,round}).then(r=>{if(!live)return;setPaper(r.paper);setHindi(r.paper.hindi);
   setMarks(r.paper.questions.map((_,i)=>before&&before.marks.length===r.paper.questions.length?before.marks[i]:null));})
   .catch(e=>{if(live)setError(e instanceof Error?e.message:'The paper could not be read.');});
  return()=>{live=false;};
 },[]);// eslint-disable-line react-hooks/exhaustive-deps
 if(!paper)return <SidePanel title={`${round} · ${candidate.name}`} onClose={onClose}>{error?<p role="alert">{error}</p>:<p role="status">Reading the question paper…</p>}</SidePanel>;
 const t=tally(paper,marks),say=(en:string,hi?:string)=>hindi&&hi?hi:en;
 const set=(i:number,v:number|null)=>setMarks(m=>m.map((x,j)=>j===i?v:x));
 const print=(answers:boolean)=>{if(!printPaper(paperHtml(paper,{answers,candidate:candidate.name,opening:openingNumber})))setBlocked('The browser stopped the print window. Allow pop-ups for HR Pulse and press Print again.');};
 async function save(){
  setBusy(true);setError('');
  try{const r=await act<Score>({action:'score',openingId,candidateId:candidate.id,version:candidate.version,round,marks,note:note.trim()});
   onSaved(`${candidate.name}: ${round} ${r.total}/${r.max} (${r.percent}%)${r.pass?', passed.':`, below the pass mark of ${r.passMark}%.`}`);}
  catch(e){setError(e instanceof Error?e.message:'Not saved.');}finally{setBusy(false);}
 }
 return <SidePanel title={`${round} · ${candidate.name}`} sub={`${paper.designation} · ${paper.questions.length} questions · ${paper.max} marks · pass ${paper.passMark}%`} busy={busy} onClose={onClose}>
  <div className="qp">
   <p className="rc-hint">The same paper for every candidate of {openingNumber}: fixed by {paper.fixedBy} on {new Date(paper.fixedAt).toLocaleDateString('en-IN',{timeZone:'Asia/Kolkata'})}.{paper.status!=='CHECKED'&&' Its questions are a draft not yet checked by the department head.'}</p>
   <div className="qp-bar">
    <button type="button" className="rc-ghost" onClick={()=>print(false)}><Printer size={14}/> Print paper</button>
    <button type="button" className="rc-ghost" onClick={()=>print(true)}><Printer size={14}/> Print examiner's copy</button>
    <div className="mp-pills" role="group" aria-label="Language"><button type="button" className={!hindi?'on':''} onClick={()=>setHindi(false)}>English</button><button type="button" className={hindi?'on':''} onClick={()=>setHindi(true)}>हिन्दी</button></div>
   </div>
   {blocked&&<p role="alert">{blocked}</p>}
   <ol className="qp-list">{paper.questions.map((q,i)=><li key={i} className="qp-q">
    <p><b>{i+1}.</b> {say(q.en,q.hi)} <small>[{q.marks}]</small></p>
    {q.opts?<div className="qp-mcq" role="group" aria-label={`Question ${i+1}`}>
      <span className="qp-right">Right: {say(q.opts[q.ans??0][0],q.opts[q.ans??0][1])}</span>
      <button type="button" className={marks[i]===q.marks?'rc-ok':'rc-ghost'} onClick={()=>set(i,q.marks)}>Right ({q.marks})</button>
      <button type="button" className={marks[i]===0?'rc-no':'rc-ghost'} onClick={()=>set(i,0)}>Wrong (0)</button></div>:
     <div className="qp-mark">{q.look&&<small className="ql-look"><b>Look for:</b> {say(q.look[0],q.look[1])}</small>}
      <label>Marks<input type="number" min={0} max={q.marks} aria-label={`Marks of question ${i+1}`} value={marks[i]??''} onChange={e=>{const v=e.target.value;set(i,v===''?null:Math.max(0,Math.min(q.marks,Math.round(Number(v)))));}}/> / {q.marks}</label></div>}
   </li>)}</ol>
   <label className="rc-form">Remark (optional)<input value={note} onChange={e=>setNote(e.target.value)} maxLength={300}/></label>
   <div className={`qp-total${t.complete?(t.pass?' pass':' fail'):''}`} role="status">
    {t.done} of {paper.questions.length} marked · {t.total} / {paper.max} · <b>{t.percent}%</b> · pass mark {paper.passMark}%
    {t.complete&&(t.pass?' · Passed':' · Below the pass mark: the candidate moves on only with a written reason')}
   </div>
   {before&&<p className="rc-hint">Saved before: {before.total}/{before.max} ({before.percent}%) by {before.by}.</p>}
   {error&&<p role="alert">{error}</p>}
   <div className="rc-form-actions"><button type="button" className="rc-ghost" onClick={onClose} disabled={busy}>Close</button>
    <button type="button" className="rc-primary" disabled={busy||!t.complete} onClick={()=>void save()}>Save marks</button></div>
  </div>
 </SidePanel>;
}

/** The marks of a candidate, round by round: "Written test 72% ✓". */
export function ScoreChips({scores}:{scores?:Record<string,Score>}){
 const list=Object.entries(scores||{});
 if(!list.length)return null;
 return <span className="qp-chips">{list.map(([round,s])=><span key={round} className={`qp-chip ${s.pass?'pass':'fail'}`} title={`${round}: ${s.total}/${s.max}, pass mark ${s.passMark}%${s.note?` · ${s.note}`:''}`}>{round} {s.percent}% {s.pass?'✓':'✗'}</span>)}</span>;
}

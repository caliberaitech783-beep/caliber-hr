/* Employee Master › View details › Document Checklist › Upload documents (owner, 31 Dec 2026: "scan multiple documents …
   all this documents should be saved as per the documents name in this p-2 … for single person"; shown
   docs/Document-Scanner-Preview.html, "Build step 1: Upload, auto-sort and filling blank boxes; the Scan button comes
   later"; then "build step 2 Scan button", scannerWindow.ts). Three screens inside the checklist: the files, the check of every page, the details read from the papers.

   - HR Pulse names each page (server/document-reader.mjs); HR looks at all of them and presses Save all. An unclear
     page and a page in another name stop the save until HR answers. Nothing is guessed.
   - Each document is kept by person-scans (one file a document, the earlier one kept as REPLACED), with no OTP.
   - The details go into the shared draft of the employee form (person-form, action draft), so the usual OTPs follow
     there. A first licence entry is saved at once, as Update licence saves it. Bank details are never filled. */
import {useEffect,useRef,useState} from 'react';
import {api} from './api';
import {EMPLOYEE_DOCUMENT_NAMES} from './employeeUpdateSections';
import LicenceUpdate,{licenceNext,licenceWords} from './LicenceUpdate';
import {LEAVE_OUT,MAX_PAGES,base64,documentFile,kindFor,pagesOf,readPages,type Page} from './documentPages';
import {dayWords,planDetails,type DetailPlan,type DetailRow,type FormView} from './documentDetails';
import {SCANNER_PROGRAM,openScanner} from './scannerWindow';
import './dashboard.css';
import './document-intake.css';

type Props={grant:string;person:{id:string;name:string;employeeId:string};/** the checklist lines that hold a document now */held:string[];
  onClose:()=>void;/** pages or details would be lost by leaving */onDirty:(dirty:boolean)=>void;/** documents were kept: read the checklist again */onSaved:()=>void;onDone:(message:string)=>void;/** a licence was written on the record */onRecord?:()=>void};
const many=(n:number,word:string)=>`${n} ${word}${n===1?'':'s'}`;
const wrong=(page:Page)=>page.other&&!page.same&&page.name!==LEAVE_OUT;
const shortName=(name:string)=>name.replace(/ \(.*$/,'').replace(/ \/ .*$/,'');

export default function DocumentIntake({grant,person,held,onClose,onDirty,onSaved,onDone,onRecord}:Props){
  const [step,setStep]=useState<'files'|'scan'|'busy'|'check'|'details'>('files');
  const [pages,setPages]=useState<Page[]>([]);
  const [busy,setBusy]=useState({text:'',done:0,of:1});
  const [problem,setProblem]=useState('');
  const [saved,setSaved]=useState<string[]>([]);
  const [failed,setFailed]=useState<Record<string,string>>({});
  const [plan,setPlan]=useState<DetailPlan>();
  const [form,setForm]=useState<FormView>();
  const [pick,setPick]=useState<Record<string,boolean>>({});
  const [taken,setTaken]=useState('');
  const [updating,setUpdating]=useState(false);
  const [scanning,setScanning]=useState(''),[missing,setMissing]=useState(false),stopScan=useRef<()=>void>(()=>{});
  useEffect(()=>()=>stopScan.current(),[]);
  const input=useRef<HTMLInputElement>(null),next=useRef(1),urls=useRef<string[]>([]),live=useRef(true),kept=useRef<Page[]>([]),top=useRef<HTMLDivElement>(null);
  useEffect(()=>{live.current=true;const list=urls.current;return()=>{live.current=false;for(const url of list)URL.revokeObjectURL(url);};},[]);
  const dirty=useRef(onDirty);dirty.current=onDirty;
  useEffect(()=>{dirty.current(step!=='files');},[step]);
  useEffect(()=>()=>dirty.current(false),[]);
  useEffect(()=>{top.current?.scrollIntoView?.({block:'nearest'});},[step]);

  /** The scanner's window (Caliber HR Scanner): its pages are read and checked as those of a file are. */
  function scan(){
    const back=pages.length?'check':'files';
    setProblem('');setMissing(false);setScanning('Opening the scanner window…');setStep('scan');
    stopScan.current=openScanner(person.name,event=>{
      if(!live.current)return;
      if(event.type==='ready')setScanning('Put the papers in the scanner and press Start scan in the scanner window.');
      else if(event.type==='scanning')setScanning(`Scanning… ${many(event.pages,'page')}.`);
      else if(event.type==='receiving')setScanning(`Receiving page ${event.page} of ${event.total}…`);
      else if(event.type==='done')void take(event.files,true);
      else{
        setStep(back);
        if(event.type==='missing')setMissing(true);
        else if(event.type==='blocked')setProblem('The browser stopped the scanner window. Allow pop-ups for HR Pulse in the address bar and press Scan again.');
        else setProblem('The scanner window was closed before its pages came. Nothing was taken from it.');
      }
    });
  }
  async function take(files:File[],scanned=false){
    if(!files.length)return;
    setProblem('');setBusy({text:'Opening the files…',done:0,of:1});setStep('busy');
    try{
      const found=(await pagesOf(files,MAX_PAGES-pages.length)).map(({blob,picture}):Page=>{const url=URL.createObjectURL(blob);urls.current.push(url);
        return {id:next.current++,blob,url,picture:picture&&!scanned,name:'',side:'',holder:'',other:false,same:false,details:{},guess:'',turn:0,unread:''};});
      if(live.current)await read(found,pages);
    }catch(error){if(live.current){setProblem((error as Error).message);setStep(pages.length?'check':'files');}}
  }
  /** Reads the pages given; the others stay as HR left them, in their place. */
  async function read(todo:Page[],rest:Page[]){
    setStep('busy');
    const done=await readPages(grant,person.name,todo,at=>{if(live.current)setBusy({text:`Reading and sorting page ${at+1} of ${todo.length}…`,done:at,of:todo.length});});
    if(!live.current)return;
    setPages([...rest,...done].sort((a,b)=>a.id-b.id));setStep('check');
  }
  const change=(id:number,to:Partial<Page>)=>setPages(list=>list.map(page=>page.id===id?{...page,...to}:page));

  const others=pages.filter(wrong),unnamed=pages.filter(page=>!page.name&&!wrong(page)),out=pages.filter(page=>page.name===LEAVE_OUT);
  const ready=pages.filter(page=>page.name&&page.name!==LEAVE_OUT&&!wrong(page));
  const names=EMPLOYEE_DOCUMENT_NAMES.filter(name=>ready.some(page=>page.name===name));
  const photos=ready.filter(page=>page.name==='Candidate photo').length,waits=others.length+unnamed.length;

  /** One document after the other; one that is refused stays on the screen with the reason, the rest are kept. */
  async function save(){
    setProblem('');setStep('busy');
    const done:string[]=[],bad:Record<string,string>={};let left=pages;
    for(const [index,name] of names.entries()){
      setBusy({text:`Saving ${name}…`,done:index,of:names.length});
      const own=ready.filter(page=>page.name===name);
      try{
        const {name:file,blob}=await documentFile(`${shortName(name)} - ${person.employeeId}`,own);
        await api(grant,'person-scans','POST',{person:person.id,checklist:true,kind:kindFor(name,own),file:{name:file,data:await base64(blob)}},90_000);
        done.push(name);kept.current.push(...own);left=left.filter(page=>!own.includes(page));
      }catch(error){bad[name]=(error as Error).message;}
    }
    if(done.length)onSaved();
    if(!live.current)return;
    const all=[...saved,...done];
    setSaved(all);setFailed(bad);setPages(left);
    if(Object.keys(bad).length)return setStep('check');
    await details(all);
  }
  const savedWords=(list:string[])=>`${many(list.length,'document')} saved, each on its own line.`;

  /** The record as it is now, against what the papers say. */
  async function details(all:string[]){
    if(!kept.current.some(page=>Object.values(page.details).some(Boolean)))return onDone(savedWords(all));
    setBusy({text:'Comparing the papers with the record…',done:0,of:1});setStep('busy');setProblem('');
    try{
      const view=await api<FormView>(grant,'person-form?person='+encodeURIComponent(person.id)),plan=planDetails(kept.current,view);
      const number=plan.rows.find(row=>row.field==='aadhaar'&&(row.state==='fill'||row.state==='differ'));
      // The same question the form asks as a number is typed: does another employee hold it already?
      const twice=number?await api<{duplicates?:Record<string,{stop:boolean;message:string}>}>(grant,'person-form','POST',{action:'check',person:person.id,fields:{aadhaar:number.got}}).catch(()=>null):null;
      if(number&&twice?.duplicates?.aadhaar?.stop){number.state='wrong';number.why=twice.duplicates.aadhaar.message;}
      if(!live.current)return;
      if(!plan.rows.some(row=>row.state!=='same')&&(!plan.licence||plan.licence.state==='same')&&!plan.notes.length)return onDone(savedWords(all)+' The details on the papers are the same as on record.');
      setForm(view);setPlan(plan);setStep('details');
    }catch(error){if(live.current)onDone(`${savedWords(all)} The details could not be compared with the record: ${(error as Error).message}`);}
  }
  /* A change that waits for its OTP, or a draft that no longer fits the record, is never written over from here. */
  const stopped=form?.waiting?`A change of this employee, kept by ${form.waiting.requestedBy} on ${form.waiting.at}, waits for its OTP. Nothing is filled now: enter these in HR Analytics after that OTP.`
    :form?.staleDraft?`A draft of this employee${form.draftBy?` by ${form.draftBy}`:''} no longer fits the record. Open the employee form in HR Analytics and settle it first.`:'';
  const takes=(row:DetailRow)=>!stopped&&(row.state==='fill'?pick[row.field]!==false:row.state==='differ'&&pick[row.field]===true);
  const chosen=plan?.rows.filter(takes)??[],open=stopped?[]:plan?.rows.filter(row=>row.state==='differ'&&pick[row.field]===undefined)??[];
  const licence=plan?.licence?.state==='fill'&&!taken&&pick.licence!==false?plan.licence:null;

  async function fill(){
    if(!form)return;
    setProblem('');setBusy({text:'Saving the details…',done:0,of:1});setStep('busy');
    const words=[savedWords(saved)];
    try{
      if(chosen.length){
        const out=await api<{conflict?:{message:string}}>(grant,'person-form','POST',{action:'draft',person:person.id,line:form.line,form:form.form,request:null,draftVersion:form.draftVersion??null,reasons:form.draftReasons||{},
          fields:{...(form.draft||{}),...Object.fromEntries(chosen.map(row=>[row.field,row.got]))}},60_000);
        if(out?.conflict){await details(saved);if(live.current)setProblem(out.conflict.message+' The record was read again: check the list and save once more.');return;}
        words.push(`${many(chosen.length,'detail')} put in the draft of the employee form: complete it in HR Analytics and send it for the OTPs.`);
      }
      if(licence){
        // "keep", never "request": if the record changed a moment ago, no OTP goes out by itself.
        try{
          const out=await api<{saved?:boolean}>(grant,'licence-updates','POST',{action:'keep',person:person.id,dlNo:licence.dlNo,dlTill:licence.dlTill},60_000);
          words.push(out?.saved?'Driving licence saved (first entry).':'The driving licence is kept in the waiting list for the RHR\'s OTP.');
          onRecord?.();
        }catch(error){words.push('The driving licence was not saved: '+(error as Error).message);}
      }
      if(taken)words.push(taken);
      if(live.current)onDone(words.join(' '));
    }catch(error){if(live.current){setProblem((error as Error).message);setStep('details');}}
  }

  const card=(page:Page)=><div className="di-page" key={page.id}>
    <span className="di-paper"><img src={page.url} alt={`Page ${page.id}`} style={{transform:`rotate(${page.turn}deg)${page.turn%180?' scale(.72)':''}`}}/></span>
    <select aria-label={`Document name of page ${page.id}`} value={page.name} onChange={event=>change(page.id,{name:event.target.value})}>
      {!page.name&&<option value="">Choose the document…</option>}
      {EMPLOYEE_DOCUMENT_NAMES.filter(name=>name!=='Candidate photo'||page.picture).map(name=><option key={name}>{name}</option>)}
      <option>{LEAVE_OUT}</option>
    </select>
    <span className="di-row"><a href={page.url} target="_blank" rel="noopener noreferrer">Page {page.id} · open large</a><button type="button" aria-label={`Rotate page ${page.id}`} onClick={()=>change(page.id,{turn:(page.turn+90)%360})}>Rotate</button></span>
    {page.guess&&!page.name&&<small>Looks like: {page.guess}</small>}
    {page.other&&page.name!==LEAVE_OUT&&<><small>Name on the paper: <b>{page.holder}</b></small>
      <label className="di-tick"><input type="checkbox" aria-label={`Page ${page.id} is the same person`} checked={page.same} onChange={event=>change(page.id,{same:event.target.checked})}/>It is the same person</label></>}
  </div>;
  const group=(tone:string,title:string,about:React.ReactNode,list:Page[])=><div className={'di-group '+tone} role="group" aria-label={title} key={title}><h4>{title}</h4><p>{about}</p><div className="di-pages">{list.map(card)}</div></div>;
  const files=<input ref={input} type="file" multiple hidden aria-label="Documents to upload" accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png" onChange={event=>{const list=Array.from(event.target.files||[]);event.target.value='';void take(list);}}/>;

  const absent=missing&&<div className="di-warn" role="alert"><p><b>The scanner program is not running on this computer.</b> It is installed once on each computer that has a scanner:</p>
    <ol><li><a href={SCANNER_PROGRAM} download>Download Caliber HR Scanner</a> and open the file.</li><li>Press Yes. If Windows warns about an unknown publisher, choose More info, then Run anyway.</li><li>Come back here and press Scan again.</li></ol>
    <p>The Windows driver of the scanner (Brother or Canon) must be installed too. The MIS scanner program is separate and is not changed. You can use Choose files meanwhile.</p></div>;

  return <div className="di" ref={top}>
    {files}
    {step==='files'&&<>
      <div className="di-top"><h3>Upload documents of {person.name}</h3><button type="button" onClick={onClose}>Back to the checklist</button></div>
      <div className="di-ways">
      <div className="di-way"><h4>Scan from the scanner</h4>
        <p>Put all papers of <b>{person.name}</b> in the scanner: up to 40 sides, which is 20 papers with both sides.</p>
        <button type="button" className="main" onClick={scan}>Scan from the scanner</button>
        <p className="di-note">A bound passbook cannot go through a feeder: use a photocopy, a cancelled cheque or a photo.</p>
      </div>
      <div className="di-way"><h4>Choose files</h4>
        <p>Choose one scanned PDF with all the papers of this employee, or many files and photos together. PDF, JPG or PNG, up to {MAX_PAGES} pages.</p>
        <button type="button" onClick={()=>input.current?.click()}>Choose files</button>
      </div></div>
      {absent}
      <p className="di-note">The pages are sent to Google Gemini to be read, as the Aadhaar card is on the joining form. You check every page before it is saved. A bank passbook or cheque is only kept: type the bank details yourself.</p>
    </>}
    {step==='scan'&&<div className="di-busy" role="status"><p>{scanning}</p><p className="di-note">Keep this page and the scanner window open. If your browser asks, allow the window.</p>
      <button type="button" onClick={()=>{stopScan.current();setStep(pages.length?'check':'files');}}>Stop</button></div>}
    {step==='busy'&&<div className="di-busy" role="status"><p>{busy.text}</p><progress max={busy.of} value={busy.done} aria-label="Progress"/><p className="di-note">Keep this window open.</p></div>}
    {step==='check'&&<>
      <div className="di-top"><h3>Check before saving</h3><span>{many(pages.length,'page')} of {person.name}</span><button type="button" disabled={pages.length>=MAX_PAGES} onClick={()=>input.current?.click()}>Add more files</button><button type="button" disabled={pages.length>=MAX_PAGES} onClick={scan}>Scan more</button></div>
      {absent}
      {saved.length>0&&<p className="di-ok" role="status">Saved: {saved.join(', ')}.</p>}
      {others.length>0&&group('red','Another name on the paper',<>This employee is <b>{person.name}</b>. Choose “{LEAVE_OUT}”, or tick that it is the same person.</>,others)}
      {unnamed.length>0&&group('orange','Not recognised',<>{unnamed.some(page=>page.unread)?<>These pages could not be read: {unnamed.find(page=>page.unread)!.unread} Choose the names yourself, or <button type="button" className="di-link" onClick={()=>void read(pages.filter(page=>page.unread&&!page.name),pages.filter(page=>!page.unread||page.name))}>read them again</button>.</>
        :<>Choose the document name, or “{LEAVE_OUT}”.</>}</>,unnamed)}
      {names.map(name=>{const own=ready.filter(page=>page.name===name);return group(failed[name]?'red':'',name,<>
        {many(own.length,'page')}{own.length>1?', saved together':''}.
        {name==='Driving licence'&&kindFor(name,own)!=='DL_COMPLETE'&&<> Only one side is here: the other side is still needed.</>}
        {name==='Candidate photo'&&own.length>1&&<b> Keep one photo; leave the others out.</b>}
        {(held.includes(name)||saved.includes(name))&&<b> Already on record: this will replace it. The old one is kept.</b>}
        {failed[name]&&<b className="di-bad"> Not saved: {failed[name]}</b>}</>,own);})}
      {out.length>0&&group('grey','Left out','These pages are not saved.',out)}
      <div className="di-foot"><span>{waits?`${many(waits,'page')} above still need${waits===1?'s':''} your answer.`:names.length?'Everything is answered. You can save.':'There is nothing to save.'}</span>
        <button type="button" onClick={onClose}>{saved.length?'Close':'Cancel'}</button>
        <button type="button" className="main" disabled={waits>0||!names.length||photos>1} onClick={()=>void save()}>Save all ({many(names.length,'document')})</button></div>
    </>}
    {step==='details'&&plan&&form&&<>
      <p className="di-ok" role="status">{savedWords(saved)}</p>
      <div className="di-top"><h3>Details read from the papers</h3></div>
      <p>Compare each one with the paper before you save it.{form.draft?` A draft${form.draftBy?` by ${form.draftBy}`:''} is there already: “on record” shows its boxes, and it is kept.`:''}</p>
      {stopped&&<p className="di-warn" role="alert">{stopped}</p>}
      {plan.notes.map(note=><p className="di-warn" key={note}>{note}</p>)}
      {(plan.rows.length>0||plan.licence)&&<div className="di-scroll"><table data-smart-print="off"><thead><tr><th>Box</th><th>On record</th><th>On the paper</th><th>What to do</th></tr></thead><tbody>
        {plan.rows.map(row=><tr key={row.field}><td><b>{row.label}</b><small>from {row.from}</small></td><td>{row.now?dayWords(row.now):<span className="di-blank">— blank</span>}</td><td>{dayWords(row.got)}</td><td>
          {row.state==='same'?'Same. Nothing to do.':row.state==='wrong'?<span className="di-bad">Not filled: {row.why}</span>:stopped?'Not filled now.'
            :row.state==='fill'?<label className="di-tick"><input type="checkbox" aria-label={`Fill ${row.label}`} checked={pick[row.field]!==false} onChange={event=>setPick(all=>({...all,[row.field]:event.target.checked}))}/>Fill this box</label>
            :<span role="radiogroup" aria-label={row.label}><b className="di-differ">Different. Choose one:</b>
              <label className="di-tick"><input type="radio" name={'di-'+row.field} checked={pick[row.field]===false} onChange={()=>setPick(all=>({...all,[row.field]:false}))}/>Keep {dayWords(row.now)}</label>
              <label className="di-tick"><input type="radio" name={'di-'+row.field} checked={pick[row.field]===true} onChange={()=>setPick(all=>({...all,[row.field]:true}))}/>Use {dayWords(row.got)}</label></span>}</td></tr>)}
        {plan.licence&&<tr><td><b>Driving licence</b><small>from Driving licence</small></td><td>{plan.licence.now||<span className="di-blank">— blank</span>}</td><td>{plan.licence.dlNo}{plan.licence.dlTill?`, valid upto ${dayWords(plan.licence.dlTill)}`:', validity not read'}</td><td>
          {taken?<b>Done in Update licence.</b>:plan.licence.state==='same'?'Same. Nothing to do.'
            :plan.licence.state==='fill'?<label className="di-tick"><input type="checkbox" aria-label="Save the driving licence" checked={pick.licence!==false} onChange={event=>setPick(all=>({...all,licence:event.target.checked}))}/>Save it (first entry, no OTP)</label>
            :<>{plan.licence.why} <button type="button" className="di-link" onClick={()=>{licenceNext.person=person.id;licenceNext.dlNo=plan.licence!.dlNo;licenceNext.dlTill=plan.licence!.dlTill;setUpdating(true);}}>Open Update licence</button></>}</td></tr>}
      </tbody></table></div>}
      {kept.current.some(page=>page.name==='Bank proof / cancelled cheque')&&<p>Bank details are not filled from the paper. Type the account number and IFSC yourself.</p>}
      {updating&&<div className="dash"><LicenceUpdate grant={grant} person={person.id} onClose={()=>setUpdating(false)} onSaved={done=>{setTaken(licenceWords(done));setUpdating(false);onRecord?.();}}/></div>}
      {chosen.length>0&&<p><b>What happens next:</b> the chosen boxes go into the draft of this employee's form in HR Analytics. Complete the form there and send it for the usual OTPs. Nothing changes in the Employee Master before that.</p>}
      <div className="di-foot"><span>{open.length?`Choose which is right: ${open.map(row=>row.label).join(', ')}.`:`${many(chosen.length+(licence?1:0),'detail')} chosen.`}</span>
        <button type="button" onClick={()=>onDone([savedWords(saved),taken].filter(Boolean).join(' '))}>{chosen.length||licence||open.length?'Save no details':'Close'}</button>
        {(chosen.length>0||licence||open.length>0)&&<button type="button" className="main" disabled={open.length>0||!(chosen.length||licence)} onClick={()=>void fill()}>Save these details</button>}</div>
    </>}
    {problem&&<p className="di-warn" role="alert">{problem}</p>}
  </div>;
}

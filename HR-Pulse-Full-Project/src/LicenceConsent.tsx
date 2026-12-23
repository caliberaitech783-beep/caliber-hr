import {useEffect,useRef,useState} from 'react';
import {FileCheck2,ImagePlus,RefreshCw,Upload,X} from 'lucide-react';
import {api} from './api';
import {SHOT_MAX} from './ParivahanCheck';

/* The signed consent for the licence check of a driver or operator already in Employee Master (owner, 23 Dec 2026: "add
   consent upload for existing drivers in Employee Master"). A new joiner's consent is uploaded on the joining form; this is for
   everybody already on the list. Server: licence-update.mjs (?consents=1, ?consent=<person>, action consent). */
export type Consent={source:'UPLOAD'|'JOINING';signed:string;signedLabel:string;by:string;at:string};
export type ConsentMarks={drivers:Set<string>;consents:Record<string,Consent>};

/** Reads which lines are drivers or operators and whose consent is on record; nothing while `on` is false. */
export function useConsents(grant:string,on:boolean,revision:unknown){
  const [marks,setMarks]=useState<ConsentMarks|null>(null);
  useEffect(()=>{
    if(!on)return;
    let live=true;
    api<{drivers:string[];consents:Record<string,Consent>}>(grant,'licence-updates?consents=1','GET',undefined,60_000)
      .then(out=>{if(live)setMarks({drivers:new Set(out.drivers),consents:out.consents||{}});}).catch(()=>{if(live)setMarks(null);});
    return()=>{live=false;};
  },[grant,on,revision]);
  const set=(person:string,consent:Consent)=>setMarks(current=>current?{...current,consents:{...current.consents,[person]:consent}}:current);
  return {marks,set};
}

async function openConsent(grant:string,person:string){
  const file=await api<{mime:string;name:string;data:string}>(grant,'licence-updates?consent='+encodeURIComponent(person));
  const url=URL.createObjectURL(new Blob([Uint8Array.from(atob(file.data),char=>char.charCodeAt(0))],{type:file.mime}));
  window.open(url,'_blank','noopener');window.setTimeout(()=>URL.revokeObjectURL(url),60_000);
}
const todayIso=()=>new Date(Date.now()+19_800_000).toISOString().slice(0,10);

/** The cell of one line: what is on record, and Upload / Replace. */
export function ConsentCell({grant,person,name,consent,onSaved}:{grant:string;person:string;name:string;consent?:Consent;onSaved:(consent:Consent)=>void}){
  const [open,setOpen]=useState(false),[problem,setProblem]=useState('');
  return <td className="lc-cell">
    {consent?<span className="lc-on"><FileCheck2 aria-hidden="true"/>{consent.source==='JOINING'?'With the joining form':`Signed ${consent.signedLabel}`}
      {consent.source==='UPLOAD'&&<button type="button" className="lc-link" onClick={()=>{setProblem('');openConsent(grant,person).catch(error=>setProblem((error as Error).message));}}>View</button>}</span>
      :<span className="lc-off">Not on record</span>}
    {consent?.source!=='JOINING'&&<button type="button" className="lc-up" aria-label={`${consent?'Replace':'Upload'} the licence check consent of ${name}`} onClick={()=>setOpen(true)}><Upload aria-hidden="true"/>{consent?'Replace':'Upload'}</button>}
    {problem&&<small className="error">{problem}</small>}
    {open&&<ConsentDialog grant={grant} person={person} name={name} onClose={()=>setOpen(false)} onSaved={saved=>{setOpen(false);onSaved(saved);}}/>}
  </td>;
}

function ConsentDialog({grant,person,name,onClose,onSaved}:{grant:string;person:string;name:string;onClose:()=>void;onSaved:(consent:Consent)=>void}){
  const [signed,setSigned]=useState(todayIso()),[file,setFile]=useState<{name:string;data:string;size:number}|null>(null),[busy,setBusy]=useState(false),[problem,setProblem]=useState('');
  const input=useRef<HTMLInputElement>(null),box=useRef<HTMLDivElement>(null);
  useEffect(()=>{box.current?.focus();const key=(event:KeyboardEvent)=>{if(event.key==='Escape')onClose();};window.addEventListener('keydown',key);return()=>window.removeEventListener('keydown',key);},[onClose]);
  function take(picked?:File|null){
    setProblem('');
    if(!picked)return;
    if(!/^(image\/png|image\/jpeg|application\/pdf)$/.test(picked.type))return setProblem('The signed form must be a photo (JPEG, PNG) or a PDF.');
    if(picked.size>SHOT_MAX)return setProblem('The signed form is larger than 2 MB. Take the photo again at a lower size.');
    const reader=new FileReader();
    reader.onload=()=>setFile({name:picked.name||'licence-check-consent',data:String(reader.result||'').replace(/^data:[^,]*,/,''),size:picked.size});
    reader.onerror=()=>setProblem('The file could not be read. Add it again.');
    reader.readAsDataURL(picked);
  }
  async function save(){
    if(!signed)return setProblem('Enter the date the employee signed.');
    if(!file)return setProblem('Add the signed consent form (a photo or a scan).');
    setBusy(true);setProblem('');
    try{const out=await api<{consent:Consent}>(grant,'licence-updates','POST',{action:'consent',person,signed,file:{name:file.name,data:file.data}},60_000);onSaved(out.consent);}
    catch(error){setProblem((error as Error).message);}finally{setBusy(false);}
  }
  return <div className="lc-shade" onMouseDown={event=>{if(event.target===event.currentTarget)onClose();}}>
    <div ref={box} className="lc-box" role="dialog" aria-modal="true" aria-label={`Licence check consent of ${name}`} tabIndex={-1}
      onPaste={event=>{const one=event.clipboardData?.files?.[0];if(one){event.preventDefault();take(one);}}}>
      <div className="lc-head"><b>Licence check consent · {name}</b><button type="button" aria-label="Close" onClick={onClose}><X aria-hidden="true"/></button></div>
      <p>Upload the consent form the employee signed (English or Hindi), as a photo or a scan. It is kept with the employee; the driving licence on record is not changed.</p>
      <label className="lc-field">Date signed<input type="date" value={signed} max={todayIso()} onChange={event=>setSigned(event.target.value)}/></label>
      <div className={'lc-drop'+(file?' on':'')} onDragOver={event=>event.preventDefault()} onDrop={event=>{event.preventDefault();take(event.dataTransfer?.files?.[0]);}}>
        {file?<span><FileCheck2 aria-hidden="true"/>{file.name} · {Math.max(1,Math.round(file.size/1024))} KB</span>:<span><ImagePlus aria-hidden="true"/>Paste, drop or choose the signed form</span>}
        <button type="button" onClick={()=>input.current?.click()}>{file?'Change':'Choose file'}</button>
        <input ref={input} type="file" hidden aria-label="Signed consent form" accept="image/png,image/jpeg,application/pdf" onChange={event=>{take(event.target.files?.[0]);event.target.value='';}}/>
      </div>
      {problem&&<p className="error" role="alert">{problem}</p>}
      <div className="lc-foot"><button type="button" onClick={onClose}>Cancel</button>
        <button type="button" className="lc-save" disabled={busy} onClick={()=>void save()}>{busy?<RefreshCw className="spin" aria-hidden="true"/>:<Upload aria-hidden="true"/>}{busy?'Saving…':'Save consent'}</button></div>
    </div>
  </div>;
}

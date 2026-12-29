/* Employee Master › View details › Document Checklist: the document itself, with the details to check it against.

   Owner, 29 Dec 2026, with the Document Checklist of CMLL22832 showing only "WhatsApp Image … .jpeg": "I am unable to
   view and preview the document so that I can check the details are correct or not". Shown four points, he chose:
   "Build as recommended: viewer with details beside it, view only, audit line; test copy first".

   - The file is read from the server (employee-documents), which writes the Audit Trail line of each opening and keeps
     the access rule it had. A file read once is kept while the window is open, so Previous / Next write no second line.
   - View only: no Download and no Open in new tab here. Do not add them without his word.
   - The details beside the document are the View's own values (the list's), never read again. */
import {useEffect,useMemo,useRef,useState,type ChangeEvent} from 'react';
import {api} from './api';
import {getEmployeeDocument} from './joiningDrafts';
import {EMPLOYEE_DOCUMENT_NAMES} from './employeeUpdateSections';
import type {ViewBlock} from './EmployeeView';
import './employee-document-viewer.css';

/** scan: a scan of the employee form (Aadhaar card, driving licence front / back, bank passbook), read from where the
    form keeps it (employee-master-register/<line>/scans); title is its own name ("Driving licence (front)"). */
export type ViewDocument={label:string;file:string;scan?:string;title?:string;/** where the scan came from, said on the line */note?:string};
type Held={file:string;url:string;pdf:boolean};
/** The files opened for one employee, kept by the View while it is open: a document opened again is not read again
    (and writes no second Audit Trail line). The View lets them go when it closes (releaseDocuments). */
export type DocumentStore={kept:Map<string,Held>;urls:string[]};
export const documentStore=():DocumentStore=>({kept:new Map(),urls:[]});
export const releaseDocuments=(store:DocumentStore)=>{for(const url of store.urls)URL.revokeObjectURL(url);store.urls.length=0;store.kept.clear();};
type Props={codes:string[];/** the Employee Master line, for a scan of the employee form */line?:string;name:string;grant:string;documents:ViewDocument[];start:number;blocks:ViewBlock[];store:DocumentStore;onClose:()=>void};

export const DOCUMENTS_BLOCK='Document Checklist';
const norm=(text:string)=>text.toLowerCase().replace(/[^a-z0-9]/g,'');
/** The checklist's own name of a document, whatever capitals or stars the list writes it with. */
export const documentType=(label:string)=>EMPLOYEE_DOCUMENT_NAMES.find(name=>norm(name)===norm(label))??label.trim();

const PERSON=[/^fullname/,/^name$/,/^employeename/];
const BIRTH=[/^dateofbirth|^dob$/];
const FATHER=[/father|spouse/];
/* Which details a document is checked against: the document's name, then the details' labels (letters and digits only). */
const COMPARE:[RegExp,RegExp[]][]=[
  [/aadhaar|aadhar/,[...PERSON,/asperaadha/,...BIRTH,/^gender/,/^aadhaa?rno$/,...FATHER,/permanentaddress/]],
  [/^pan/,[...PERSON,...FATHER,...BIRTH,/^panno|^pan$/]],
  [/bankproof|cheque/,[...PERSON,/^bankname/,/accountno/,/^ifsc/,/^branch/]],
  [/drivinglicence|drivinglicense/,[...PERSON,...BIRTH,...FATHER,/licen[cs]e|^dl/]],
  [/photo/,[...PERSON,/^gender/,...BIRTH,/identificationmark/]],
  [/uan|pf/,[...PERSON,/^uan/,/^pf/,...BIRTH]],
  [/esic/,[...PERSON,/esic/]],
  [/education/,[...PERSON,/^qualification/,/^board/,/^institute/,/yearofpassing/,/percentage|cgpa/]],
  [/experience|previousemployment/,[...PERSON,/^employername/,/^previousdesignation/,/^fromdate/,/^todate/,/lastdrawn/]],
  [/vtc/,[...PERSON,/vtc/,/^designation/]],
  [/medical/,[...PERSON,...BIRTH,/bloodgroup/,/medical/]],
  [/addressproof/,[...PERSON,/presentaddress/,/permanentaddress/]],
  [/police/,[...PERSON,...FATHER,/permanentaddress/,/police/,/^resident/]],
  [/competency/,[...PERSON,/^designation/,/competency/]],
  [/selfdeclaration/,[...PERSON,...FATHER,/permanentaddress/]],
];
const OTHER=[...PERSON,...FATHER,...BIRTH];

/** The details of the View that a document is checked against, in the order of the rule; a blank one is listed too.
    Family Details are a family member's (their date of birth, their Aadhaar), never the employee's: left out
    (29 Dec 2026, "Family Date of Birth" stood beside the employee's Aadhaar). */
const NOT_THE_EMPLOYEE='Family Details';
export function compareDetails(label:string,blocks:ViewBlock[]):[string,string][]{
  const rule=COMPARE.find(([document])=>document.test(norm(label)))?.[1]??OTHER;
  const items=blocks.filter(block=>block.name!==DOCUMENTS_BLOCK&&block.name!==NOT_THE_EMPLOYEE&&!block.assets).flatMap(block=>block.items);
  const out:[string,string][]=[],seen=new Set<string>();
  for(const test of rule)for(const item of items){
    const key=norm(item.label);
    if(!test.test(key)||seen.has(key))continue;
    seen.add(key);out.push([item.label,item.value]);
  }
  return out;
}

const base64=(file:File)=>new Promise<string>((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result).split(',')[1]||'');reader.onerror=()=>reject(Error('Unable to read the document'));reader.readAsDataURL(file);});
const isPdf=(file:File)=>file.type==='application/pdf'||/\.pdf$/i.test(file.name);
const ZOOMS=[0.5,0.75,1,1.5,2,3];

/** A phone photo is often sideways: the picture itself is turned, so it still scrolls and zooms as a picture. */
async function turned(url:string,degrees:number){
  if(!degrees)return url;
  const image=new Image();
  await new Promise((resolve,reject)=>{image.onload=resolve;image.onerror=()=>reject(Error('The picture could not be turned.'));image.src=url;});
  const side=degrees%180!==0,canvas=document.createElement('canvas');
  canvas.width=side?image.naturalHeight:image.naturalWidth;canvas.height=side?image.naturalWidth:image.naturalHeight;
  const context=canvas.getContext('2d');
  if(!context)throw Error('The picture could not be turned.');
  context.translate(canvas.width/2,canvas.height/2);context.rotate(degrees*Math.PI/180);
  context.drawImage(image,-image.naturalWidth/2,-image.naturalHeight/2);
  const blob=await new Promise<Blob|null>(resolve=>canvas.toBlob(resolve,'image/jpeg',0.92));
  if(!blob)throw Error('The picture could not be turned.');
  return URL.createObjectURL(blob);
}

export default function EmployeeDocumentViewer({codes,line,name,grant,documents,start,blocks,store,onClose}:Props){
  const [at,setAt]=useState(start);
  const [held,setHeld]=useState<Held>();
  const [state,setState]=useState<'reading'|'shown'|'missing'|'error'>('reading');
  const [error,setError]=useState('');
  const [zoom,setZoom]=useState(1);
  const [turn,setTurn]=useState(0);
  const [turnedUrl,setTurnedUrl]=useState('');
  const [saving,setSaving]=useState(false);
  const upload=useRef<HTMLInputElement>(null);
  const current=documents[at]??documents[0];
  const type=documentType(current.label),kept=current.scan?'scan:'+current.scan:type,title=current.title||current.label;
  const details=useMemo(()=>compareDetails(current.label,blocks),[current.label,blocks]);
  const hold=(file:File)=>{const url=URL.createObjectURL(file);store.urls.push(url);const entry={file:file.name,url,pdf:isPdf(file)};store.kept.set(kept,entry);return entry;};

  useEffect(()=>{
    let live=true;
    setZoom(1);setTurn(0);setTurnedUrl('');setError('');
    const ready=store.kept.get(kept);
    if(ready){setHeld(ready);setState('shown');return;}
    setHeld(undefined);setState('reading');
    (async()=>{
      let file:File|undefined,refused='';
      if(current.scan){
        // A scan of the employee form: one copy, read from where the form keeps it. The server writes the Audit Trail line.
        try{
          const answer=await api<{name:string;mime:string;content:string}>(grant,`employee-master-register/${line}/scans?kind=${encodeURIComponent(current.scan)}`);
          file=new File([Uint8Array.from(atob(answer.content),c=>c.charCodeAt(0))],answer.name,{type:answer.mime});
        }catch(problem){refused=(problem as Error)?.message||'The scan could not be read.';}
        if(!live)return;
        if(file){setHeld(hold(file));setState('shown');}else{setError(refused);setState('error');}
        return;
      }
      // Every code of the employee is asked at the same time (the joining form's and the Excel line's); the first
      // in the list that has the file is shown.
      const answers=await Promise.allSettled(codes.map(code=>api<{name:string;mime:string;content:string}>(grant,'employee-documents?employeeCode='+encodeURIComponent(code)+'&documentType='+encodeURIComponent(type))));
      for(const answer of answers){
        if(answer.status==='fulfilled'){if(!file)file=new File([Uint8Array.from(atob(answer.value.content),c=>c.charCodeAt(0))],answer.value.name,{type:answer.value.mime});continue;}
        const message=(answer.reason as Error)?.message||'';
        // "not found" is an older form whose file never reached the server; anything else is said as it is.
        if(!/not found/i.test(message)&&!refused)refused=message;
      }
      // An older form: the copy this browser kept when the form was filled on this computer.
      if(!file)for(const code of codes){file=await getEmployeeDocument(code,type).catch(()=>undefined);if(file)break;}
      if(!live)return;
      if(file){setHeld(hold(file));setState('shown');}
      else if(refused){setError(refused);setState('error');}
      else setState('missing');
    })();
    return ()=>{live=false;};
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[kept,grant,line,codes.join('|')]);

  useEffect(()=>{
    if(!held||held.pdf||!turn){setTurnedUrl('');return;}
    let live=true;
    turned(held.url,turn).then(url=>{if(url!==held.url)store.urls.push(url);if(live)setTurnedUrl(url);},problem=>{if(live)setError((problem as Error).message);});
    return ()=>{live=false;};
  },[held,turn]);

  const step=(by:number)=>setAt(index=>Math.min(documents.length-1,Math.max(0,index+by)));
  const close=useRef(onClose);close.current=onClose;
  useEffect(()=>{
    // Before the View's own Escape: Escape closes the document, not the employee.
    const key=(event:KeyboardEvent)=>{
      if(event.key==='Escape'){event.stopPropagation();close.current();}
      else if(event.key==='ArrowRight')step(1);
      else if(event.key==='ArrowLeft')step(-1);
    };
    window.addEventListener('keydown',key,true);
    return ()=>window.removeEventListener('keydown',key,true);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[documents.length]);

  async function restore(event:ChangeEvent<HTMLInputElement>){
    const file=event.target.files?.[0];event.target.value='';
    if(!file)return;
    setSaving(true);setError('');
    try{
      await api(grant,'employee-documents','POST',{employeeCode:codes[0],documentType:type,name:file.name,content:await base64(file)});
      setHeld(hold(file));setState('shown');
    }catch(problem){setError((problem as Error).message||'The document could not be uploaded.');}
    finally{setSaving(false);}
  }

  const zoomAt=ZOOMS.indexOf(zoom);
  const picture=held&&!held.pdf;
  return <div className="edv-veil" onMouseDown={event=>{if(event.target===event.currentTarget)onClose();}}>
    <div className="edv-box" role="dialog" aria-modal="true" aria-label={`${title} document`}>
      <div className="edv-head">
        <span className="edv-title"><b>{title}</b><small title={held?.file||current.file}>{name} · {held?.file||current.file}{current.scan?' · scan of the employee form':''}</small></span>
        <span className="edv-tools" role="group" aria-label="Document tools">
          <button type="button" disabled={at<=0} onClick={()=>step(-1)}>‹ Previous</button>
          <span className="edv-count">{at+1} of {documents.length}</span>
          <button type="button" disabled={at>=documents.length-1} onClick={()=>step(1)}>Next ›</button>
          <i aria-hidden="true"/>
          <button type="button" aria-label="Zoom out" disabled={!picture||zoomAt<=0} onClick={()=>setZoom(ZOOMS[zoomAt-1])}>−</button>
          <span className="edv-count">{Math.round(zoom*100)}%</span>
          <button type="button" aria-label="Zoom in" disabled={!picture||zoomAt>=ZOOMS.length-1} onClick={()=>setZoom(ZOOMS[zoomAt+1])}>+</button>
          <button type="button" disabled={!picture} onClick={()=>setTurn(value=>(value+90)%360)}>Rotate</button>
        </span>
        <button type="button" className="edv-close" autoFocus onClick={onClose}>Close document</button>
      </div>
      <div className="edv-body">
        <div className="edv-paper" onContextMenu={event=>event.preventDefault()}>
          {state==='reading'&&<p role="status" className="edv-note">Reading the document…</p>}
          {state==='shown'&&held&&(held.pdf
            ?<iframe title={`${title} PDF`} src={held.url+'#toolbar=0&navpanes=0'}/>
            :<img src={turnedUrl||held.url} alt={title} draggable={false} style={{width:`${zoom*100}%`}}/>)}
          {state==='missing'&&<div className="edv-note">
            <p><b>This file is not in HR Pulse.</b> Only its name was saved: it was attached on another computer and never uploaded. Upload the original document once and it opens here for everyone.</p>
            <button type="button" disabled={saving} onClick={()=>upload.current?.click()}>{saving?'Uploading…':'Upload original document'}</button>
            <input ref={upload} hidden type="file" aria-label={`Upload original ${current.label}`} accept=".jpg,.jpeg,.png,.pdf,image/jpeg,image/png,application/pdf" onChange={event=>void restore(event)}/>
          </div>}
          {error&&<p role="alert" className="edv-note error">{error}</p>}
        </div>
        <div className="edv-side" role="group" aria-label="Check against">
          <h4>Check against</h4>
          <p className="edv-hint">The details entered for {name}. Compare each with the document.</p>
          {details.length?<dl>{details.map(([label,value])=><div key={label}><dt>{label}</dt><dd className={value?'':'blank'}>{value||'— not filled'}</dd></div>)}</dl>
            :<p className="edv-hint">No detail of this employee is entered for this document.</p>}
          <p className="edv-foot">View only. Each opening is written in the Audit Trail.</p>
        </div>
      </div>
    </div>
  </div>;
}

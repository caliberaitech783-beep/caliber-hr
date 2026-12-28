import {useEffect,useMemo,useState} from 'react';
import {api,savedSession} from './api';
import {getEmployeeDocument} from './joiningDrafts';
import './attached-documents.css';

/* Owner, 28 Dec 2026, on the review form of CMLL23091 showing "WhatsApp Image … .jpeg" only as text: "unable to view the
   image which is uploaded i want everyone should be viewing anything attached documenet by the site hr".
   Every document attached to the employee is listed above the form with View: what the server holds for the employee
   (the checklist documents and the bulk ones), and any detail of the form that holds a file's name. */
type Doc={documentType:string;name:string};
type Shown={title:string;file:string;url:string;pdf:boolean};
const FILE=/\.(pdf|jpe?g|png)$/i;
const typeOf=(label:string)=>label.replace(/^Upload /,'').trim();

export default function AttachedDocuments({code,office}:{code:string;office:Record<string,string>}){
 const[held,setHeld]=useState<Doc[]|null>(null),[shown,setShown]=useState<Shown|null>(null),[busy,setBusy]=useState(''),[error,setError]=useState('');
 const grant=savedSession()?.grant;
 useEffect(()=>{let live=true;setHeld(null);
  if(grant&&code)api<Doc[]>(grant,'employee-documents?list=1&employeeCode='+encodeURIComponent(code)).then(rows=>{if(live)setHeld(Array.isArray(rows)?rows:[]);},()=>{if(live)setHeld([]);});
  else setHeld([]);
  return()=>{live=false;};},[grant,code]);
 useEffect(()=>()=>{if(shown)URL.revokeObjectURL(shown.url);},[shown]);
 useEffect(()=>{if(!shown)return;const key=(event:KeyboardEvent)=>{if(event.key==='Escape'){event.stopPropagation();setShown(null);}};window.addEventListener('keydown',key,true);return()=>window.removeEventListener('keydown',key,true);},[shown]);
 const docs=useMemo(()=>{
  const all=new Map<string,Doc>();
  for(const doc of held||[])if(doc?.documentType)all.set(doc.documentType.toLowerCase(),{documentType:doc.documentType,name:doc.name||''});
  for(const [label,value] of Object.entries(office)){const type=typeOf(label),name=String(value||'').trim();if(name&&FILE.test(name)&&!name.includes('|')&&!all.has(type.toLowerCase()))all.set(type.toLowerCase(),{documentType:type,name});}
  return [...all.values()].sort((a,b)=>a.documentType.localeCompare(b.documentType));
 },[held,office]);
 async function view(doc:Doc){
  setError('');setBusy(doc.documentType);
  try{
   let file:File|undefined;
   if(grant)try{const data=await api<{name:string;mime:string;content:string}>(grant,'employee-documents?employeeCode='+encodeURIComponent(code)+'&documentType='+encodeURIComponent(doc.documentType));file=new File([Uint8Array.from(atob(data.content),c=>c.charCodeAt(0))],data.name,{type:data.mime});}catch{/* an older form: the copy kept in this browser */}
   if(!file)file=await getEmployeeDocument(code,doc.documentType).catch(()=>undefined);
   if(!file)throw Error(`${doc.documentType}: the file is not in HR Pulse. It was attached on another computer and not uploaded; ask the Site HR to attach it again.`);
   setShown({title:doc.documentType,file:file.name,url:URL.createObjectURL(file),pdf:file.type==='application/pdf'||/\.pdf$/i.test(file.name)});
  }catch(e){setError((e as Error).message);}finally{setBusy('');}
 }
 if(held===null)return <div className="ad-box"><p className="ad-note" role="status">Reading the attached documents…</p></div>;
 return <div className="ad-box" role="group" aria-label="Documents attached">
  <p className="ad-title"><strong>Documents attached</strong> <span>{docs.length?`${docs.length} · press View to open`:'None attached to this form.'}</span></p>
  {docs.length>0&&<div className="ad-list">{docs.map(doc=><div className="ad-doc" key={doc.documentType}><span className="ad-name"><b>{doc.documentType}</b>{doc.name&&<small title={doc.name}>{doc.name}</small>}</span><button type="button" aria-label={`View ${doc.documentType}`} disabled={!!busy} onClick={()=>void view(doc)}>{busy===doc.documentType?'Opening…':'View'}</button></div>)}</div>}
  {error&&<p className="error" role="alert">{error}</p>}
  {shown&&<div className="ad-veil" onClick={event=>{if(event.target===event.currentTarget)setShown(null);}}><div className="ad-view" role="dialog" aria-modal="true" aria-label={`${shown.title} document`}>
   <div className="ad-head"><span><b>{shown.title}</b><small>{shown.file}</small></span><a href={shown.url} target="_blank" rel="noreferrer">Open in new tab</a><a href={shown.url} download={shown.file}>Download</a><button type="button" autoFocus onClick={()=>setShown(null)}>Close</button></div>
   <div className="ad-body">{shown.pdf?<object data={shown.url} type="application/pdf" aria-label={`${shown.title} PDF`}><p>This PDF cannot be shown here. Use Open in new tab or Download.</p></object>:<img src={shown.url} alt={shown.title}/>}</div>
  </div></div>}
 </div>;
}

import {useEffect,useState} from 'react';
import {X} from 'lucide-react';
import {downloadBlob} from './api';
import {exportAllowed} from './accessRights';
import {pdfName,printLetters,readLetter,typeName,type Copy,type FullLetter,type GetForm,type Html} from './letters';

/** A letter on paper. No script can run in the frame, whoever wrote the letter. */
export function Paper({form,letter,copy,title}:{form:GetForm;letter:{ref:string;html:Html;letterLang:string;officeLang:string};copy:Copy;title:string}){
 const[html,setHtml]=useState('');
 useEffect(()=>{let live=true;void form().then(f=>{if(live)setHtml(f.lettersDocument([letter],[copy]));}).catch(()=>{});return()=>{live=false;};},[form,letter,copy]);
 return <iframe className="lt-paper" title={title} sandbox="allow-same-origin" srcDoc={html}/>;
}

/** A kept letter, exactly as it was issued. */
export function LetterWindow({grant,id,form,onClose}:{grant:string;id:string;form:GetForm;onClose:()=>void}){
 const[letter,setLetter]=useState<FullLetter|null>(null),[copy,setCopy]=useState<Copy>('employee'),[error,setError]=useState(''),[busy,setBusy]=useState('');
 useEffect(()=>{let live=true;readLetter(grant,id).then(l=>{if(live){setLetter(l);if(!l.html.employee)setCopy('office');}}).catch(e=>{if(live)setError((e as Error).message);});return()=>{live=false;};},[grant,id]);
 useEffect(()=>{const close=(e:KeyboardEvent)=>{if(e.key==='Escape')onClose();};window.addEventListener('keydown',close);return()=>window.removeEventListener('keydown',close);},[onClose]);
 const copies=(['employee','office'] as Copy[]).filter(c=>letter?.html[c]);
 const print=async()=>{if(letter)printLetters((await form()).lettersDocument([letter],copies,letter.ref));};
 const pdf=async()=>{
  if(!letter)return;setBusy('Preparing the PDF…');setError('');
  try{await (await form()).lettersPdf([letter],copies,blob=>downloadBlob(pdfName(letter),blob));}
  catch{setError('The PDF tool could not be loaded. Use Print and choose “Save as PDF”.');}finally{setBusy('');}
 };
 return <div className="lt-veil" onMouseDown={e=>{if(e.target===e.currentTarget)onClose();}}><div className="lt-window" role="dialog" aria-modal="true" aria-label={letter?`${typeName(letter.type)} ${letter.ref}`:'Letter'}>
  <div className="lt-window-head"><div><h2>{letter?typeName(letter.type):'Letter'}</h2>{letter&&<p className="mp-note">{letter.ref} · {letter.employeeName}{letter.withdrawn?' · Withdrawn':''}</p>}</div><button type="button" className="mp-close" aria-label="Close" onClick={onClose}><X size={18}/></button></div>
  {error&&<p className="error" role="alert">{error}</p>}{!letter&&!error&&<p className="mp-note">Opening the letter…</p>}
  {letter&&<><div className="lt-row">{copies.length>1&&copies.map(c=><button key={c} type="button" className={copy===c?'primary mp-add':'mp-ghost'} aria-pressed={copy===c} onClick={()=>setCopy(c)}>{c==='employee'?'Employee copy':'Office copy'}</button>)}<span className="mp-grow"/>
   {exportAllowed()&&<><button type="button" className="mp-ghost" onClick={()=>void print()}>Print</button><button type="button" className="mp-ghost" disabled={!!busy} onClick={()=>void pdf()}>{busy||'Download PDF'}</button></>}</div>
   {copies.length?<Paper form={form} letter={letter} copy={copy} title={`${typeName(letter.type)} ${letter.ref}`}/>:<p className="mp-note">The printed text of this old letter was not kept. Its facts are in the history.</p>}</>}
 </div></div>;
}

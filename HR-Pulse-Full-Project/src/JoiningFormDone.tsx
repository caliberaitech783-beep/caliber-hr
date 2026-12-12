import {useEffect,useState,type RefObject} from 'react';
import {Download,Pencil,X} from 'lucide-react';
import {api,savedSession} from './api';
import {printedStamp,reportPdf} from './smartPrint/smartPrintModel';

export type SubmittedJoining = {code: string; name: string; officeData: Record<string,unknown>};

const shown = (value: unknown): string => Array.isArray(value)?value.map(shown).filter(Boolean).join(' · ')
  :value&&typeof value==='object'?JSON.stringify(value):String(value??'').trim();

/** The filled joining form as Field / Value lines; a field left blank is not printed. */
export function joiningFormRows(officeData: Record<string,unknown>) {
  return Object.entries(officeData).map(([field,value])=>[field.replace(/\s*\*$/,''),shown(value)]).filter(([,value])=>value);
}

export function downloadJoiningForm({code,name,officeData}: SubmittedJoining, printedBy = '') {
  const {blob}=reportPdf({title:`Joining form - ${code}`,subtitle:name,filters:'',printedBy,printedAt:printedStamp(),page:'A4 portrait',
    columns:[{key:'field',label:'Field'},{key:'value',label:'Value'}],rows:joiningFormRows(officeData),total:joiningFormRows(officeData).length});
  const url=URL.createObjectURL(blob),link=document.createElement('a');
  link.href=url;link.download=`Joining-form-${code.replace(/[^A-Za-z0-9-]+/g,'-')}.pdf`;link.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}

export function JoiningFormDone({done,onEdit,onClose}: {done: SubmittedJoining; onEdit: () => Promise<void>; onClose: () => void}) {
  const [message,setMessage]=useState(''),[busy,setBusy]=useState(false);
  useEffect(()=>setMessage(''),[done.code]);
  return <section className="trial-handoff" role="region" aria-label="Joining form submitted">
    <span><b>{done.name}</b> ({done.code}): joining form submitted.</span>
    <button type="button" className="employee-import" onClick={()=>{try{downloadJoiningForm(done,savedSession()?.profile?.name);}catch(error){setMessage((error as Error).message);}}}><Download/>Download joining form</button>
    <button type="button" className="employee-import" disabled={busy} onClick={()=>{setBusy(true);setMessage('');void onEdit().catch((error:Error)=>setMessage(error.message)).finally(()=>setBusy(false));}}><Pencil/>Edit Employee Master</button>
    <button type="button" aria-label="Close joining form panel" onClick={onClose}><X/></button>
    {message&&<p role="alert">{message}</p>}
  </section>;
}

type Holder = {code: string; name: string; site: string; status: string};

/** Pops up when the joining form's Aadhaar (scanned or typed) already belongs to an employee. It only warns. */
export function JoiningAadhaarAlert({form}: {form: RefObject<HTMLFormElement|null>}) {
  const [aadhaar,setAadhaar]=useState(''),[holders,setHolders]=useState<Holder[]>([]);
  useEffect(()=>{
    const node=form.current;if(!node)return;
    const read=()=>{const input=node.elements.namedItem('Aadhaar No.') as HTMLInputElement|null;setAadhaar((input?.value||'').replace(/\D/g,''));};
    const first=setTimeout(read);   // a draft or a trial may have filled the number already
    node.addEventListener('input',read);node.addEventListener('change',read);
    return()=>{clearTimeout(first);node.removeEventListener('input',read);node.removeEventListener('change',read);};
  },[form]);
  useEffect(()=>{
    setHolders([]);
    const grant=savedSession()?.grant;
    if(!grant||!/^\d{12}$/.test(aadhaar))return;
    let canceled=false;
    api<{employees?: Holder[]}>(grant,'telegram/trial-history','POST',{aadhaar}).then(result=>{if(!canceled)setHolders(result.employees||[]);}).catch(()=>{/* a warning only: the form stays usable */});
    return()=>{canceled=true;};
  },[aadhaar]);
  if(!holders.length)return null;
  return <div className="modal-backdrop"><section className="modal" role="alertdialog" aria-modal="true" aria-labelledby="joining-aadhaar-title">
    <div className="modal-heading"><h2 id="joining-aadhaar-title">Already an employee</h2></div>
    <p>This Aadhaar belongs to an existing employee. Check before you go on.</p>
    <ul>{holders.map(holder=><li key={holder.code+holder.name}><b>{holder.code||'No Employee ID'}</b> · {holder.name} · {holder.site||'Site not recorded'} · {holder.status||'Status not recorded'}</li>)}</ul>
    <div className="form-actions"><button type="button" className="primary" autoFocus onClick={()=>setHolders([])}>Close</button></div>
  </section></div>;
}

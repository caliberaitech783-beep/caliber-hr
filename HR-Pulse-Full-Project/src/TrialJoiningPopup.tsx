import {useEffect,useState} from 'react';
import {createPortal} from 'react-dom';
import {ClipboardList} from 'lucide-react';
import {api} from './api';

/* Owner, 12 Dec 2026: once the Directors clear a trial candidate, Site HR is asked to fill the joining form. The
   permanent Employee ID is made there, and the cards filled under the trial form number move to it. */
type Waiting={formNo:string;name:string;site:string;employeeCode:string};
const POLL_MS=120_000,seenKey='hr-trial-joining-seen';
const readSeen=():string[]=>{try{return JSON.parse(sessionStorage.getItem(seenKey)||'[]');}catch{return [];}};
const writeSeen=(ids:string[])=>{try{sessionStorage.setItem(seenKey,JSON.stringify(ids));}catch{/* private window */}};

export default function TrialJoiningPopup({grant,onOpen}:{grant:string;onOpen:()=>void}){
 const[rows,setRows]=useState<Waiting[]>([]),[open,setOpen]=useState(false);
 async function load(){
  try{
   const out=await api<{rows?:Waiting[]}>(grant,'telegram/trial-joining-pending'),waiting=out?.rows||[];
   setRows(waiting);const seen=readSeen();if(waiting.some(row=>!seen.includes(row.formNo)))setOpen(true);
  }catch{/* not available: nothing to remind */}
 }
 useEffect(()=>{void load();const timer=window.setInterval(()=>{if(document.visibilityState!=='hidden')void load();},POLL_MS);return()=>window.clearInterval(timer);},[grant]);
 function close(){writeSeen([...new Set([...readSeen(),...rows.map(row=>row.formNo)])]);setOpen(false);}
 if(!rows.length)return null;
 const label=rows.length+' trial joining'+(rows.length===1?'':'s')+' to complete';
 return <>
  <button type="button" className="trial-joining-header" aria-label={label} title={label} aria-haspopup="dialog" onClick={()=>setOpen(true)}>
   <ClipboardList aria-hidden="true"/><span>Trial Joining</span><b>{rows.length}</b>
  </button>
  {open&&createPortal(<div className="salary-ov"><div className="salary-md" role="dialog" aria-label="Trial joining to complete">
  <h3>Complete the joining form</h3>
  <p>The Directors have approved {rows.length===1?'this candidate':'these candidates'}. Fill the joining form to give the permanent Employee ID.</p>
  <ul>{rows.map(row=><li key={row.formNo}><b>{row.name}</b> · {row.formNo}{row.site?` · ${row.site}`:''}</li>)}</ul>
  <div className="actions"><button type="button" onClick={close}>Later</button> <button type="button" className="primary" onClick={()=>{close();onOpen();}}>Open Trial Form</button></div>
 </div></div>,document.body)}
 </>;
}

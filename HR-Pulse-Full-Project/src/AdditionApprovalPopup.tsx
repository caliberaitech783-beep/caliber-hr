import {useEffect,useState} from 'react';
import {api} from './api';
import './addition-popup.css';

/* Owner, 20 Nov 2026: whoever's turn it is on an employee addition (Site HR → PM / HOD → Office HR → Regional HR →
   Directors) gets this pop-up when they open Caliber HR and can Approve / Reject here. */
type Step={stage:number;label:string;approvers:string[];otp?:boolean;otpBy?:string[]};
export type AdditionApproval={id:string;code:string;name:string;kind:string;state:string;stage:number;version:number;approvers:string[];requested_by:string;approval_steps?:Step[];designation?:string;data:Record<string,unknown>};
const POLL_MS=120_000;
export const roleTitle=(label='')=>label==='HR Manager'?'Site HR':label==='Project Manager'?'PM / HOD':/^Office HR/.test(label)?'Office HR':label==='HR Manager — either one'?'Regional HR':label==='Final approval — any one'?'Directors (final)':/^Directors — approve by OTP/.test(label)?'Directors (OTP)':label.replace(/ — .*/,'');
const stepsOf=(row:AdditionApproval):Step[]=>row.approval_steps?.length?row.approval_steps:row.approvers.map(actor=>({stage:1,label:'Approval',approvers:[actor]}));
/* At the Directors' OTP step it is Regional HR's turn (they enter the OTP); a Director can only reject there. */
export const otpTurn=(row:AdditionApproval,actor:string)=>row.kind==='employees'&&row.state==='PENDING'&&!!stepsOf(row)[row.stage]?.otp&&!!stepsOf(row)[row.stage]?.otpBy?.includes(actor);
export const myTurn=(row:AdditionApproval,actor:string)=>otpTurn(row,actor)||row.kind==='employees'&&row.state==='PENDING'&&row.requested_by!==actor&&!!stepsOf(row)[row.stage]?.approvers.includes(actor);
const site=(row:AdditionApproval)=>String(row.data?.siteId||'').replace(/^[^·]*·\s*/,'')||'—';
const seenKey='hr-addition-popup-seen';
const readSeen=():string[]=>{try{return JSON.parse(sessionStorage.getItem(seenKey)||'[]');}catch{return [];}};
const writeSeen=(ids:string[])=>{try{sessionStorage.setItem(seenKey,JSON.stringify(ids));}catch{/* private window */}};

export default function AdditionApprovalPopup({grant,actor,onOpenApprovals}:{grant:string;actor:string;onOpenApprovals?:()=>void}){
 const[rows,setRows]=useState<AdditionApproval[]>([]),[open,setOpen]=useState(false);
 /* Owner, 5 Dec 2026 ("it prints the wrong OTP"): a box holds only what was typed for that employee (kept by the form's id),
    and is emptied when a new OTP is sent, when the OTP is refused or accepted, when the form leaves the list and when the
    pop-up is closed. A number typed for an older OTP must never be left standing in the box. */
 const[otp,setOtp]=useState<Record<string,string>>({});
 const clearOtp=(id:string)=>setOtp(o=>{if(!(id in o))return o;const rest={...o};delete rest[id];return rest;});
 const[reason,setReason]=useState<Record<string,string>>({}),[rejecting,setRejecting]=useState(''),[busy,setBusy]=useState(''),[error,setError]=useState(''),[done,setDone]=useState('');
 async function load(){
  if(!actor)return;
  try{
   const all=await api<AdditionApproval[]>(grant,'approvals');
   const mine=all.filter(row=>myTurn(row,actor));setRows(mine);
   setOtp(o=>{const kept=Object.fromEntries(Object.entries(o).filter(([id])=>mine.some(row=>row.id===id&&otpTurn(row,actor))));return Object.keys(kept).length===Object.keys(o).length?o:kept;});
   const seen=readSeen();if(mine.some(row=>!seen.includes(`${row.id}:${row.stage}`)))setOpen(true);
  }catch{/* no Approval Management access: nothing to show */}
 }
 useEffect(()=>{void load();const timer=window.setInterval(()=>void load(),POLL_MS);return()=>window.clearInterval(timer);},[grant,actor]);
 function later(){writeSeen([...new Set([...readSeen(),...rows.map(row=>`${row.id}:${row.stage}`)])]);setOtp({});setOpen(false);}
 async function decide(row:AdditionApproval,decision:'APPROVED'|'REJECTED'){
  const comments=(reason[row.id]||'').trim();
  if(decision==='REJECTED'&&!comments){setRejecting(row.id);setError('Write the reason for rejecting, then press Reject again.');return;}
  setBusy(row.id);setError('');
  try{
   const r=await api<{otpSentTo?:string[]}>(grant,`approvals/${row.id}/decision`,'POST',{version:row.version,decision,comments});
   const steps=stepsOf(row),next=steps[row.stage+1];
   setDone(decision==='REJECTED'?`${row.name}: rejected, sent back to Site HR.`:r?.otpSentTo?`${row.name}: approved. The Directors got the OTP on Telegram; ask one of them and enter it below.`:next?`${row.name}: approved, sent to ${roleTitle(next.label)}.`:`${row.name}: final approval given, employee is now Active.`);
   setRejecting('');await load();
  }catch(e){setError((e as Error).message);}finally{setBusy('');}
 }
 async function sendOtp(row:AdditionApproval,verify:boolean){
  setBusy(row.id);setError('');
  try{
   if(verify){await api(grant,`approvals/${row.id}/otp-verify`,'POST',{otp:otp[row.id]||''});setDone(`${row.name}: Directors' OTP accepted, employee is now Active.`);}
   else{const r=await api<{sentTo:string[];expires?:string}>(grant,`approvals/${row.id}/otp`,'POST',{});setDone(`${row.name}: new OTP sent to the Directors (${r.sentTo.join(' / ')||'none linked'}). The earlier OTP no longer works.${r.expires?` The new OTP is valid till ${new Date(r.expires).toLocaleTimeString('en-IN',{timeZone:'Asia/Kolkata',hour:'2-digit',minute:'2-digit',hour12:false})} IST.`:''}`);}
   clearOtp(row.id);
   await load();
  }catch(e){clearOtp(row.id);setError(`${row.name}: ${(e as Error).message}`);}finally{setBusy('');}
 }
 if(!rows.length&&!done)return null;
 if(!open)return rows.length?<button className="addition-popup-chip" onClick={()=>setOpen(true)}>👤 {rows.length} employee addition{rows.length===1?'':'s'} waiting for you</button>:null;
 return <div className="modal-backdrop"><section className="modal addition-popup" role="dialog" aria-modal="true" aria-labelledby="addition-popup-title">
  <div className="modal-heading"><h2 id="addition-popup-title">Employee addition — your approval{rows.length>1?` (${rows.length})`:''}</h2><button aria-label="Close" onClick={later}>×</button></div>
  {done&&<p className="addition-popup-done" role="status">{done}</p>}
  {error&&<p className="error" role="alert">{error}</p>}
  {!rows.length&&<p>Nothing else is waiting for you.</p>}
  {rows.map(row=>{const steps=stepsOf(row);return <article className="addition-popup-item" key={row.id}>
   <header><strong>{row.name}</strong><span>{row.code}</span></header>
   <p>{site(row)}{row.designation?` · ${row.designation}`:''} · initiated by {row.requested_by}</p>
   <ol className="addition-route" aria-label="Approval route">{steps.map((step,index)=><li key={index} className={index<row.stage?'done':index===row.stage?'current':''}>{roleTitle(step.label)}</li>)}</ol>
   {otpTurn(row,actor)?<>
    <p className="addition-popup-step">Step {row.stage+1} of {steps.length}: <b>Directors</b> — a Director can approve directly. If none can (out of station), ask one for the OTP sent to them on Telegram and enter it: the employee becomes Active.</p>
    <div className="addition-popup-actions"><label>OTP from a Director<input inputMode="numeric" autoComplete="off" name={`director-otp-${row.id}`} aria-describedby={`otp-for-${row.id}`} maxLength={6} value={otp[row.id]||''} onChange={e=>{const v=e.target.value.replace(/\D/g,'');setOtp(o=>({...o,[row.id]:v}));}}/></label>
     <button className="primary" disabled={!!busy||(otp[row.id]||'').length!==6} onClick={()=>void sendOtp(row,true)}>{busy===row.id?'Checking…':'Enter OTP'}</button><button disabled={!!busy} onClick={()=>void sendOtp(row,false)}>Resend OTP</button></div>
    <p className="addition-popup-step" id={`otp-for-${row.id}`}>Enter only the OTP of the newest Telegram message for <b>{row.name} ({row.code})</b>.</p>
   </>:<>
   <p className="addition-popup-step">Step {row.stage+1} of {steps.length}: <b>{roleTitle(steps[row.stage]?.label)}</b> (you){row.stage+1===steps.length?' — final approval makes the employee Active':steps[row.stage+1]?.otp?" — your approval sends the Directors Approve / Reject with a backup OTP":steps[row.stage]?.otp?' — approve to make the employee Active':''}</p>
   {rejecting===row.id&&<label>Reason for rejecting<textarea value={reason[row.id]||''} maxLength={2000} onChange={e=>setReason(r=>({...r,[row.id]:e.target.value}))}/></label>}
   <div className="addition-popup-actions">{<button className="primary" disabled={!!busy} onClick={()=>void decide(row,'APPROVED')}>{busy===row.id?'Saving…':'✅ Approve'}</button>}<button disabled={!!busy} onClick={()=>rejecting===row.id?void decide(row,'REJECTED'):(setRejecting(row.id),setError(''))}>❌ Reject</button></div>
   </>}
  </article>;})}
  <footer className="addition-popup-footer">
   {onOpenApprovals&&<button onClick={()=>{later();onOpenApprovals();}}>Open full form</button>}
   <button onClick={later}>Later</button>
  </footer>
 </section></div>;
}

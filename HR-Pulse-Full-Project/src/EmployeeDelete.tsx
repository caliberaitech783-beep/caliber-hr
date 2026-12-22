import {useEffect,useRef,useState} from 'react';
import {KeyRound,RefreshCw,Send,Trash2,X} from 'lucide-react';
import {api} from './api';

/* Delete permanently, in Employee Master (owner, 21 Dec 2026: "in employee master add delete button which will be working
   as delete peramanatly … give delete access to only RHR viratsingh and vinodpinjarkar and give the delete OTP to Owner
   Manishchadda, Mohitchadda, Rohitkarade"; asked, he chose: only the employee record is erased, Delete is refused while
   something is open, many ticked employees under one OTP). The RHR ticks employees on the list; this box shows each of
   them with what is erased or why it cannot be, asks one OTP on CMLLHRBOT and deletes only when that OTP is entered.
   Server: server/employee-delete.mjs. */

export type DeleteLine={id?:string;code:string;name:string;site:string;designation?:string;status?:string;what?:string;ok?:boolean;reason?:string};
export type DeleteBatch={id:string;reason:string;sentTo:string[];requestedBy:string;expires:string;triesLeft:number;rows:DeleteLine[];notOnBot?:string[]};
type Check={rows:DeleteLine[];max:number;minutes:number;sentTo:{name:string;onBot:boolean}[]};
type Done={deleted:{code:string;name:string;site:string;erased:string[]}[];refused:{code:string;name:string;reason:string}[]};

export const DELETE_REASONS=['Duplicate line','Wrong entry','Not our employee','Other (type it)'] as const;
const time=(at:string)=>new Date(at).toLocaleTimeString('en-IN',{timeZone:'Asia/Kolkata',hour:'2-digit',minute:'2-digit',hour12:true}).toUpperCase();
const who=(line:{code:string;name:string})=>[line.code,line.name].filter(Boolean).join(' ');
/** What the OTP did, in words, for the line above the list. */
export const deleteWords=(done:Done)=>[done.deleted.length?`${done.deleted.length===1?`${who(done.deleted[0])} was`:`${done.deleted.length} employees were`} deleted permanently from Employee Master${done.deleted.length>1?`: ${done.deleted.map(who).join(', ')}`:''}.`:'Nobody was deleted.',
  ...done.refused.map(one=>`Not deleted: ${who(one)}: ${one.reason}`)].join(' ');

/** ids: the ticked lines (a new request). batch: an OTP already asked, opened again. */
export default function EmployeeDelete({grant,ids,batch:waiting,onClose,onDone}:{grant:string;ids:string[];batch?:DeleteBatch;onClose:()=>void;onDone:(message:string,deleted:number)=>void}){
  const dialog=useRef<HTMLDialogElement>(null);
  const [check,setCheck]=useState<Check|null>(null),[batch,setBatch]=useState<DeleteBatch|null>(waiting||null),[left,setLeft]=useState<DeleteLine[]>([]);
  const [choice,setChoice]=useState(''),[typed,setTyped]=useState(''),[otp,setOtp]=useState(''),[busy,setBusy]=useState(waiting?'':'load'),[problem,setProblem]=useState('');
  useEffect(()=>{
    const element=dialog.current!;
    if(typeof element.showModal==='function')element.showModal();else element.open=true;
    return()=>{if(typeof element.close==='function')element.close();};
  },[]);
  useEffect(()=>{
    if(waiting)return;
    let live=true;
    api<Check>(grant,'employee-delete','POST',{action:'check',ids},60_000).then(out=>{if(live)setCheck(out);}).catch(error=>{if(live)setProblem((error as Error).message);}).finally(()=>{if(live)setBusy('');});
    return()=>{live=false;};
  },[grant,ids,waiting]);

  const good=check?.rows.filter(row=>row.ok)||[],bad=check?.rows.filter(row=>!row.ok)||[];
  const reason=(choice===DELETE_REASONS[3]?typed:choice).trim(),sentTo=check?.sentTo.map(owner=>owner.name).join(' / ')||'Manish Chadda / Mohit Chadda / Rohit Karade';
  const offBot=check?.sentTo.filter(owner=>!owner.onBot).map(owner=>owner.name)||[];
  async function ask(){
    setProblem('');
    if(reason.replace(/[^A-Za-z]/g,'').length<5)return setProblem('Choose or write why these employees are deleted.');
    setBusy('ask');
    try{
      const out=await api<{batch:DeleteBatch|null;refused:DeleteLine[]}>(grant,'employee-delete','POST',{action:'request',ids:good.map(row=>row.id),reason},60_000);
      setLeft(out.refused);
      if(out.batch){setBatch(out.batch);setOtp('');}else setProblem('None of these employees can be deleted now. The reasons are below.');
    }catch(error){setProblem((error as Error).message);}finally{setBusy('');}
  }
  async function verify(){
    setProblem('');
    if(!batch)return;
    if(!/^\d{6}$/.test(otp.trim()))return setProblem('Enter the 6-digit OTP.');
    setBusy('verify');
    try{const out=await api<Done>(grant,'employee-delete','POST',{action:'verify',batch:batch.id,otp:otp.trim()},90_000);onDone(deleteWords(out),out.deleted.length);}
    // A refused OTP is emptied from the box, so an old number is never left in it.
    catch(error){setOtp('');setProblem((error as Error).message);}finally{setBusy('');}
  }
  async function cancel(){
    if(!batch)return;
    setBusy('cancel');setProblem('');
    try{await api(grant,'employee-delete','POST',{action:'cancel',batch:batch.id});onDone('The delete request was cancelled. Nobody was deleted.',0);}
    catch(error){setProblem((error as Error).message);}finally{setBusy('');}
  }

  const lines=(rows:DeleteLine[],last:(row:DeleteLine)=>string|undefined,heading:string)=><div className="em-del-list" role="region" aria-label={heading} tabIndex={0}>
    <table data-smart-print="off"><thead><tr><th scope="col">Sr.</th><th scope="col">Employee ID</th><th scope="col">Name</th><th scope="col">Site</th><th scope="col">Designation</th><th scope="col">Status</th><th scope="col">{heading}</th></tr></thead>
      <tbody>{rows.map((row,index)=><tr key={(row.id||row.code)+index}><td>{index+1}</td><td>{row.code||'—'}</td><td>{row.name||'—'}</td><td>{row.site||'—'}</td><td>{row.designation||'—'}</td><td>{row.status||'—'}</td><td>{last(row)||'—'}</td></tr>)}</tbody></table>
  </div>;

  return <dialog ref={dialog} className="modal em-del" aria-labelledby="em-del-title" onCancel={event=>{event.preventDefault();if(!busy)onClose();}}>
    <div className="modal-heading">
      <h2 id="em-del-title"><Trash2 aria-hidden="true"/>Delete permanently</h2>
      <button type="button" disabled={Boolean(busy)} aria-label="Close delete" onClick={onClose}><X aria-hidden="true"/></button>
    </div>
    {busy==='load'&&<p role="status">Checking the ticked employees…</p>}

    {!batch&&check&&<>
      <p className="em-del-warn" role="note">This erases the employee from Employee Master for good, with the joining form of a person who joined through HR Pulse. It cannot be undone. Locked attendance, loans, leave and salary already processed stay. For a person who has left, set Status to LEFT instead.</p>
      {good.length>0&&lines(good,row=>row.what,'What is erased')}
      {bad.length>0&&<><h3>{bad.length===1?'1 employee cannot be deleted now':`${bad.length} employees cannot be deleted now`}</h3>{lines(bad,row=>row.reason,'Why not')}</>}
      {good.length>0?<>
        <div className="em-del-form">
          <label>Why they are deleted
            <select value={choice} disabled={Boolean(busy)} onChange={event=>setChoice(event.target.value)}>
              <option value="">Choose a reason</option>
              {DELETE_REASONS.map(one=><option key={one} value={one}>{one}</option>)}
            </select>
          </label>
          {choice===DELETE_REASONS[3]&&<label>Reason
            <input value={typed} maxLength={200} disabled={Boolean(busy)} placeholder="Write the reason" onChange={event=>setTyped(event.target.value)}/>
          </label>}
        </div>
        <p className="em-del-note">The OTP goes on CMLLHRBOT (Telegram) to {sentTo}, with every name above. Any one of them tells it to you. Nothing is deleted until you enter it here.{offBot.length?` Not on the bot now, so not reached: ${offBot.join(', ')}.`:''}</p>
        <div className="form-actions">
          <button type="button" disabled={Boolean(busy)} onClick={onClose}>Close</button>
          <button type="button" className="em-del-go" disabled={Boolean(busy)} onClick={()=>void ask()}>{busy==='ask'?<RefreshCw className="spin" aria-hidden="true"/>:<Send aria-hidden="true"/>}{busy==='ask'?'Sending…':`Send OTP for ${good.length} ${good.length===1?'employee':'employees'}`}</button>
        </div>
      </>:<div className="form-actions"><button type="button" onClick={onClose}>Close</button></div>}
    </>}

    {batch&&<>
      <p className="em-del-warn" role="note">Once the right OTP is entered, {batch.rows.length===1?'this employee is':`these ${batch.rows.length} employees are`} erased from Employee Master for good. It cannot be undone.</p>
      {lines(batch.rows,row=>row.what,'What is erased')}
      {left.length>0&&<><h3>Left out of this request</h3>{lines(left,row=>row.reason,'Why not')}</>}
      <div className="em-del-otp" role="group" aria-label="Enter the delete OTP">
        <p><KeyRound aria-hidden="true"/><span>OTP sent on CMLLHRBOT to {batch.sentTo.join(' / ')}. Reason: <b>{batch.reason}</b>. Asked by {batch.requestedBy}. Valid till {time(batch.expires)}; {batch.triesLeft} {batch.triesLeft===1?'try':'tries'} left.{batch.notOnBot?.length?` Not on the bot, so not reached: ${batch.notOnBot.join(', ')}.`:''}</span></p>
        <input aria-label="Delete OTP" inputMode="numeric" autoComplete="off" name={'employee-delete-otp-'+batch.id} maxLength={6} placeholder="6-digit OTP" value={otp} disabled={Boolean(busy)} onChange={event=>setOtp(event.target.value.replace(/\D/g,''))}/>
        <button type="button" className="em-del-go" disabled={Boolean(busy)} onClick={()=>void verify()}>{busy==='verify'?'Deleting…':`Verify OTP and delete ${batch.rows.length}`}</button>
        <button type="button" disabled={Boolean(busy)} onClick={()=>void cancel()}>{busy==='cancel'?'Cancelling…':'Cancel this request'}</button>
      </div>
    </>}
    {problem&&<p className="error" role="alert">{problem}</p>}
  </dialog>;
}

// Salary approval, payroll steps 4, 9 and 10 (owner, 28 Nov 2026): the "Review and approval" tab of Salary Processing.
// The saved calculation of the opened location and month as the reviewer sees it (his deck's columns, no salary
// breakup): RHR holds the exceptions with a remark and saves once; the Director holds more, releases a hold with an
// OTP and approves; any level sends the sheet back with a remark; the trail of every step is under it.
// Rule: shared/salary-approval.mjs; routes: server/routes/salary-approval.mjs.
import React,{useEffect,useState} from 'react';
import {TRAIL,RETURN_TO,HOLD_REMARK_MIN,REASON_MIN,subTotal} from '../shared/salary-approval.mjs';
import {monthLabel} from '../shared/final-roster.mjs';
import {PersonSearch,personMatches} from './salary-search.jsx';
import {RUN_SCHEME_LABEL} from '../shared/salary-calc.mjs';
import {waitingFixesNote} from '../shared/salary-rerun.mjs';

const inr=value=>value===''||value===null||value===undefined?'':'₹'+Math.round(Number(value)||0).toLocaleString('en-IN');
const stamp=value=>value?new Date(value).toLocaleString('en-IN',{timeZone:'Asia/Kolkata',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',hour12:false}):'';
const money=(key,label)=>({key,label,value:r=>r[key]??'',render:r=>inr(r[key])});
const plural=(count,one,many)=>count===1?one:many;
// What a step of the trail says besides who and when.
const trailNote=step=>{
 const d=step.details||{};
 if(step.action==='saved')return `${d.employees??''} employees · to pay ${inr(d.toPay)}`;
 if(step.action==='approved')return `Passing ${d.passing} · ${inr(d.passAmount)} · on hold ${d.onHold} · ${inr(d.holdAmount)}${d.autoHeld?` (${d.autoHeld} by the system: no bank details)`:''}${d.bankEmployees!==undefined?` · bank file ${d.bankEmployees} · ${inr(d.bankTotal)}`:''}`;
 if(step.action==='rhr-passed')return `Passing ${d.passing} · ${inr(d.passAmount)} · on hold ${d.onHold} · ${inr(d.holdAmount)}`;
 if(step.action==='auto-held')return `${step.remark} · to pay ${inr(d.toPay)}`;
 if(step.action==='ledger-released')return `${step.remark} · ${inr(d.toPay)} to ${d.paidTo||''} · OTP of ${(d.approvedBy||[]).join(', ')}${d.enteredBy?`, entered by ${d.enteredBy}`:''}`;
 if(step.action==='ledger-release-asked')return `${step.remark} · ${d.paidTo||''} · sent to ${(d.sentTo||[]).join(', ')}`;
 if(step.action==='bank-exported'||step.action==='bank-downloaded')return `${d.fileNo} · ${d.employees} employees · ${inr(d.total)}${d.downloads?` · taken ${d.downloads} times`:''}`;
 if(step.action==='sent-back')return `To ${d.to}: ${step.remark}`;
 if(step.action==='released'||step.action==='reopened')return `${step.remark} · OTP of ${(d.approvedBy||[]).join(', ')}${d.enteredBy?`, entered by ${d.enteredBy}`:''}`;
 if(step.action==='release-asked'||step.action==='reopen-asked')return `${step.remark} · sent to ${(d.sentTo||[]).join(', ')}`;
 return step.remark||'';
};

export default function SalaryApproval({ask,site,month,scheme,ReportSection,onChanged,said=''}){
 const label=RUN_SCHEME_LABEL[scheme]||'';
 const [data,setData]=useState(null),[error,setError]=useState(''),[done,setDone]=useState(''),[busy,setBusy]=useState(''),[turn,setTurn]=useState(0);
 const [picked,setPicked]=useState(''),[remark,setRemark]=useState(''),[back,setBack]=useState({to:'',remark:''}),[reason,setReason]=useState(''),[otp,setOtp]=useState('');
 // Search narrows the lines shown only (owner's deck: "Search employee ID or name"); actions mean the whole sheet.
 const [query,setQuery]=useState(''),[released,setReleased]=useState(null);
 useEffect(()=>{let live=true;
  ask(`/api/salary/review?site=${encodeURIComponent(site.site)}&month=${month}&scheme=${scheme}`).then(a=>{if(live){setData(a);setError('');}}).catch(e=>{if(live)setError(e.message);});
  return()=>{live=false};},[turn]);
 if(error&&!data)return <p className="cr-error" role="alert">{error}</p>;
 // The OTP of the approved sheet was taken: the page reads everything again, and the result stands here, where the box was.
 const result=said&&!done&&!released?<p className="am-notice sa-otp-result" role="status"><strong>{said}</strong> Nothing more needs to be done.</p>:null;
 if(!data)return <>{result}<p className="cr-progress" role="status">Reading the sheet of {site.site}…</p></>;
 const trailColumns=[{key:'at',label:'When',value:r=>stamp(r.at)},{key:'calcNo',label:'Calc no.',value:r=>r.calcNo},{key:'action',label:'Step',value:r=>TRAIL[r.action]||r.action},
  {key:'by',label:'By',value:r=>r.by,render:r=><span>{r.by}{r.role&&<span className="cr-sub">{r.role}</span>}</span>},{key:'employee',label:'Employee',value:r=>r.employeeId?`${r.employeeId} ${r.name}`:''},{key:'note',label:'Remark',value:trailNote}];
 const trail=<ReportSection key="sa-trail" reportKey="Salary approval trail" title={`Approval trail · ${label} · ${site.site} · ${monthLabel(month)}`} category="salary-trail" recordDateFilter={false}
  description="Every step of this month's salary at this location, with the time and the user: saved, held, released, passed, sent back, approved." rows={data.trail} columns={trailColumns} rowKey={r=>r.at+r.action+r.calcNo+(r.employeeId||'')} emptyMessage="Nothing yet."/>;
 if(!data.run)return <>
  <p className="am-note">Office HR has not saved the {label} salary calculation of {site.site} for {monthLabel(month)} yet. Once it is saved (Salary sheet), it comes here for RHR's review and then the Director's approval.</p>
  {data.trail.length>0&&trail}
 </>;
 const {run,summary,can,rows}=data,s=summary,director=run.status==='rhr_passed'||run.status==='approved';
 const send=async(what,url,body,after)=>{
  setBusy(what);setError('');setDone('');if(what!=='verify')setReleased(null);
  try{const answer=await ask(url,{method:'POST',body:JSON.stringify({site:site.site,month,scheme,calcNo:run.calcNo,...body})});await after(answer);}
  catch(e){setError(e.message);}finally{setBusy('');}
 };
 const again=message=>{setDone(message);setRemark('');setOtp('');setTurn(n=>n+1);};
 const chosen=rows.find(r=>r.number===picked),held=chosen?.hold||null,wasReleased=Boolean(chosen&&released&&released.number===chosen.number);
 const releaseRequest=chosen?data.requests.find(r=>r.purpose==='release'&&r.number===chosen.number):null,reopenRequest=data.requests.find(r=>r.purpose==='reopen');
 const shown=rows.filter(row=>personMatches(row,query)),filtered=shown.length!==rows.length,total=subTotal(shown);
 const columns=[{key:'employeeId',label:'Employee ID',value:r=>r.employeeId||''},{key:'name',label:'Name',value:r=>r.name,render:r=>r.total?r.name:<span>{r.name}<span className="cr-sub">{r.designation}{r.trial?' · held on approval until the Directors approve the trial':''}{r.bankProblem?' · no bank details':''}</span></span>},
  money('gross','Gross salary'),money('deductions','Total deduction'),money('net','Net payment'),money('exGratia','Ex-gratia'),money('toPay','To pay'),
  {key:'remark',label:director?'Hold remark':'Hold remark *',value:r=>r.hold?.remark||'',render:r=>r.total?'':r.hold?<span>{r.hold.remark}<span className="cr-sub">{r.hold.auto?'System, at the approval by ':r.hold.role+' · '}{r.hold.by} · {stamp(r.hold.at)}</span></span>:'—'},
  {key:'action',label:'Action',value:r=>r.total?'':r.hold?'Held':'',render:r=>r.total?'':r.hold?<span className="fr-state fr-open">Held</span>:can.hold?<span className="cr-sub">Press to hold</span>:''}];
 const act=can.hold||can.release;
 return <>
  <div className="cr-summary" aria-label="Summary">
   <span><strong>{s.employees}</strong> employees</span><span><strong>{s.passing}</strong> to pass</span><span><strong>{s.onHold}</strong> on hold</span><span><strong>{inr(s.passAmount)}</strong> to pay (passing)</span>
   <span className={'fr-state '+(run.status==='approved'?'fr-locked':'fr-open')}>{run.calcNo} · {run.stage}</span>
   <span>Saved by {run.savedBy} · {stamp(run.savedAt)}</span>
   {run.status==='approved'&&<span className="fr-state fr-locked">Approved by {run.approvedBy} · {stamp(run.approvedAt)}</span>}
  </div>
  {data.sentBack&&<p className="cr-refused">Sent back to {data.sentBack.to} by {data.sentBack.by} ({data.sentBack.role}) on {stamp(data.sentBack.at)}: {data.sentBack.remark}</p>}
  {data.stale&&<p className="cr-refused">{data.stale}</p>}
  {/* A warning, not a stop: fixes made on the locked roster reach pay only by the re-run of the month. */}
  {data.waitingFixes>0&&<p className="cr-refused" role="status">{waitingFixesNote(data.waitingFixes,data.waitingPaid)}</p>}
  {s.noBank>0&&run.status!=='approved'&&<p className="cr-refused">{s.noBank} passing {plural(s.noBank,'salary has','salaries have')} no bank account no. or IFSC on the sheet, so the bank file cannot pay {plural(s.noBank,'it','them')}. When the Director approves, the system puts {plural(s.noBank,'it','them')} on hold ("No bank details"); {plural(s.noBank,'it waits','they wait')} in the Hold salary ledger until the salary master has the account.</p>}
  {done&&<p className="am-notice" role="status">{done}</p>}
  {rows.length>0&&<PersonSearch query={query} setQuery={setQuery} shown={shown.length} total={rows.length}/>}
  <ReportSection key="sa-sheet" reportKey="Salary review sheet" title={`Step ${director?4:3} · ${director?'Director':'RHR'} review: employee-wise salary sheet · ${label} · ${site.site} · ${monthLabel(month)}`} category="salary-review" recordDateFilter={false}
   description={director?'The sheet as RHR passed it, with RHR\'s holds and remarks. The Director may hold more salaries or release a hold with an OTP, then approves: every salary not on hold passes for payment.'
    :'The sheet as Office HR saved it. RHR holds only the exceptions, each with a remark, then saves once: every salary not on hold passes to the Director.'}
   rows={shown.length?[...shown,{total:true,number:'total',name:filtered?`Sub total · ${shown.length} shown of ${rows.length} employees`:`Sub total · ${rows.length} employees`,...total}]:[]} columns={columns} rowKey={r=>r.number} isTotalRow={r=>Boolean(r.total)}
   rowClassName={r=>r.total?'tt-total':(r.hold?'fr-has-open ':'')+(r.number===picked?'report-row-picked':'')} onRowClick={act?r=>{if(!r.total){setPicked(r.number);setRemark('');setOtp('');setError('');setReleased(null);}}:null} emptyMessage={rows.length?'Nobody on the sheet matches the search.':'Nobody on the sheet.'}/>
  {chosen&&act&&<div className="am-form">
   <h2>{chosen.employeeId} {chosen.name} · to pay {inr(chosen.toPay)}</h2>
   {!held&&can.hold&&<><label>Hold remark (at least {HOLD_REMARK_MIN} letters)<input value={remark} maxLength={300} placeholder="e.g. Attendance query, Docs pending" onChange={e=>setRemark(e.target.value)}/></label>
    <div className="am-actions"><button type="button" className="cr-run" disabled={Boolean(busy)||remark.trim().length<HOLD_REMARK_MIN} onClick={()=>void send('hold','/api/salary/review/hold',{number:chosen.number,remark},a=>again(`Salary of ${a.name} is on hold: ${a.remark}.`))}>{busy==='hold'?'Saving…':'Hold this salary'}</button>
     <button type="button" onClick={()=>setPicked('')}>Close</button></div>
    <p className="am-note">A held salary is not paid with the rest. Once this sheet moves on, only a Director can release the hold, with an OTP.</p></>}
   {held&&<p className="am-note">On hold by {held.by} ({held.role}) since {stamp(held.at)}: {held.remark}</p>}
   {held&&held.mine&&can.hold&&<div className="am-actions"><button type="button" disabled={Boolean(busy)} onClick={()=>void send('unhold','/api/salary/review/unhold',{number:chosen.number},a=>again(`Hold on ${a.name} taken off.`))}>{busy==='unhold'?'Saving…':'Take the hold off'}</button>
    <button type="button" onClick={()=>setPicked('')}>Close</button></div>}
   {/* The OTP was taken: the box leaves at once and the result stands in its place while the sheet is read again. */}
   {wasReleased&&<p className="am-notice" role="status"><strong>{released.text}</strong> Nothing more needs to be done.</p>}
   {held&&!wasReleased&&!(held.mine&&can.hold)&&can.release&&<div className="fr-unlock">
    {!releaseRequest&&<div className="am-actions"><button type="button" disabled={Boolean(busy)} onClick={()=>void send('ask','/api/salary/review/otp',{purpose:'release',number:chosen.number},()=>again('The OTP to release this salary was sent to the Directors.'))}>{busy==='ask'?'Sending…':'Release (OTP): send the OTP to the Director'}</button>
     <button type="button" onClick={()=>setPicked('')}>Close</button></div>}
    {releaseRequest&&<><p className="am-note">OTP sent to {releaseRequest.sentTo.join(', ')} on {releaseRequest.channels.join(' / ')||'Telegram'}, with the hold remark. It is valid until {stamp(releaseRequest.expiresAt)}.</p>
     <label>Director's OTP<input inputMode="numeric" maxLength={6} value={otp} onChange={e=>setOtp(e.target.value.replace(/\D/g,''))}/></label>
     <div className="am-actions"><button type="button" className="cr-run" disabled={Boolean(busy)||otp.length!==6} onClick={()=>void send('verify','/api/salary/review/otp/verify',{id:releaseRequest.id,otp},a=>{const text=`Hold on ${a.name} released. The salary passes with the rest.`;setReleased({number:chosen.number,text});again('');})}>{busy==='verify'?'Checking…':'Release with OTP'}</button>
      <button type="button" disabled={Boolean(busy)} onClick={()=>void send('ask','/api/salary/review/otp',{purpose:'release',number:chosen.number},()=>again('A new OTP was sent to the Directors.'))}>Send a new OTP</button>
      <button type="button" disabled={Boolean(busy)} onClick={()=>void send('cancel','/api/salary/review/otp/cancel',{id:releaseRequest.id},()=>again('The OTP request was cancelled. The OTP no longer works; the salary stays on hold.'))}>{busy==='cancel'?'Cancelling…':'Cancel this request'}</button></div></>}
   </div>}
   {held&&!held.mine&&can.hold&&!can.release&&<p className="am-note">This hold was saved. Only a Director can release it, with an OTP, once the sheet is with the Director.</p>}
  </div>}
  {result}
  {error&&<p className="cr-error" role="alert">{error}</p>}
  <div className="am-form">
   <h2>{run.status==='saved'?'RHR: save and pass':run.status==='rhr_passed'?'Director: approve':run.status==='approved'?'Approved for payment':'Sent back to Office HR'}</h2>
   <p className="am-note">Summary · Reviewed {s.employees} · On hold {s.onHold} · {inr(s.holdAmount)} · Passing {s.passing} · {inr(s.passAmount)}{s.onHold?` (held by RHR ${s.heldByRhr}, by Director ${s.heldByDirector})`:''}</p>
   {can.pass&&<div className="am-actions"><button type="button" className="cr-run" disabled={Boolean(busy)||Boolean(data.stale)} onClick={()=>void send('pass','/api/salary/review/pass',{},a=>onChanged(`${a.calcNo} reviewed by RHR: ${a.passing} ${plural(a.passing,'salary passes','salaries pass')} to the Director (${inr(a.passAmount)}), ${a.onHold} on hold.`))}>{busy==='pass'?'Saving…':`Save and pass ${s.passing}`}</button></div>}
   {can.approve&&<div className="am-actions"><button type="button" className="cr-run" disabled={Boolean(busy)||Boolean(data.stale)} onClick={()=>void send('approve','/api/salary/review/approve',{},a=>onChanged(`${a.calcNo} approved: ${a.passing} ${plural(a.passing,'salary passes','salaries pass')} for payment (${inr(a.passAmount)}), ${a.onHold} on hold (${inr(a.holdAmount)})${a.autoHeld?`, of which ${a.autoHeld} put on hold by the system for no bank details`:''}. The Finance bank file has ${a.bankEmployees} ${plural(a.bankEmployees,'salary','salaries')}, ${inr(a.bankTotal)}.`))}>{busy==='approve'?'Saving…':`Approve · ${s.passing-s.noBank} pass for payment`}</button></div>}
   {can.returnTo.length>0&&<div className="fr-unlock">
    <div className="am-grid">
     {can.returnTo.length>1&&<label>Send back to<select value={back.to} onChange={e=>setBack({...back,to:e.target.value})}><option value="">Choose…</option>{can.returnTo.map(to=><option key={to} value={to}>{RETURN_TO[to]}</option>)}</select></label>}
     <label>Why is the sheet sent back? (at least {REASON_MIN} letters)<input value={back.remark} maxLength={500} onChange={e=>setBack({...back,remark:e.target.value})}/></label>
    </div>
    <div className="am-actions"><button type="button" disabled={Boolean(busy)||back.remark.trim().length<REASON_MIN||(can.returnTo.length>1&&!back.to)} onClick={()=>void send('return','/api/salary/review/return',{to:back.to||can.returnTo[0],remark:back.remark},a=>onChanged(`${a.calcNo} sent back to ${a.to}: ${a.remark}`))}>{busy==='return'?'Saving…':can.returnTo.length>1?'Send back':`Send back to ${RETURN_TO[can.returnTo[0]]}`}</button></div>
   </div>}
   {!can.pass&&!can.approve&&run.status!=='approved'&&<p className="am-note">{run.status==='returned'?'Office HR corrects the entries and saves the calculation again; it then comes for review again.':`This sheet is ${run.stage.toLowerCase()}${run.turn?`. Only the ${run.turn} of the location acts on it now`:''}.`}</p>}
   {run.status==='approved'&&<div className="fr-unlock">
    {s.onHold>0&&<p className="am-note">{s.onHold} {plural(s.onHold,'salary is','salaries are')} on hold. A held salary is now released from the Hold salary ledger tab, with a Director's OTP, and is paid in a bank file of its own.</p>}
    {data.exported?<p className="am-note">Nothing changes after approval. The bank file {data.exported} of this sheet was exported by Finance, so the sheet is not opened again.</p>
     :<p className="am-note">Nothing changes after approval. A change needs the sheet opened again with a Director's OTP{data.directors.length?` (${data.directors.join(', ')})`:''}; it then comes back to the Director and is approved again. Once Finance has exported the bank file the sheet is not opened again.</p>}
    {can.reopen&&!reopenRequest&&<><label>Why does the approved sheet have to be opened again? (at least {REASON_MIN} letters)<input value={reason} maxLength={500} onChange={e=>setReason(e.target.value)}/></label>
     <div className="am-actions"><button type="button" disabled={Boolean(busy)||reason.trim().length<REASON_MIN} onClick={()=>void send('reopen','/api/salary/review/otp',{purpose:'reopen',reason},()=>{setReason('');again('The OTP to open the approved sheet was sent to the Directors.');})}>{busy==='reopen'?'Sending…':'Send OTP request to the Director'}</button></div></>}
    {can.reopen&&reopenRequest&&<><p className="am-note">OTP sent to {reopenRequest.sentTo.join(', ')} on {reopenRequest.channels.join(' / ')||'Telegram'} for: {reopenRequest.reason}. It is valid until {stamp(reopenRequest.expiresAt)}.</p>
     <label>Director's OTP<input inputMode="numeric" maxLength={6} value={otp} onChange={e=>setOtp(e.target.value.replace(/\D/g,''))}/></label>
     <div className="am-actions"><button type="button" disabled={Boolean(busy)||otp.length!==6} onClick={()=>void send('verify','/api/salary/review/otp/verify',{id:reopenRequest.id,otp},a=>onChanged(`${a.calcNo} is open again and back with the Director: ${String(a.reason||'').trim().replace(/[.\s]+$/,'')}.`))}>{busy==='verify'?'Checking…':'Open again with OTP'}</button>
      <button type="button" disabled={Boolean(busy)} onClick={()=>void send('reopen','/api/salary/review/otp',{purpose:'reopen',reason:reopenRequest.reason},()=>again('A new OTP was sent to the Directors.'))}>Send a new OTP</button>
      <button type="button" disabled={Boolean(busy)} onClick={()=>void send('cancel','/api/salary/review/otp/cancel',{id:reopenRequest.id},()=>again('The OTP request was cancelled. The OTP no longer works; the sheet stays approved.'))}>{busy==='cancel'?'Cancelling…':'Cancel this request'}</button></div></>}
   </div>}
  </div>
  {trail}
 </>;
}

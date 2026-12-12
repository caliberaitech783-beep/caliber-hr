// Re-run salary for the month with one OTP (owner, 5 Dec 2026): the panel above Salary Processing's Step 1. A fix made while
// the roster is locked waits; this re-runs the whole month: Preview re-run (writes nothing) → the reason and one OTP of
// Mohit / Manish Chadda → the run in the background, site by site → the result per site with the new SC numbers.
// Step 1 the sites, Step 2 the people of the site pressed (old → new), Step 3 what the re-run cannot fix, the fixes waiting
// and the later months to re-run next; Step 4 the result of the run (with the later months to re-run next, and for a run that
// stopped the sites it never reached). Rule: shared/salary-rerun.mjs; routes: server/routes/salary-rerun.mjs.
import {idLabel} from '../shared/trial-id.mjs';
import React,{useEffect,useRef,useState} from 'react';
import {RERUN_REASON_MIN,RERUN_PREVIEW_MINUTES,laterMonthsNote} from '../shared/salary-rerun.mjs';
import {monthLabel} from '../shared/final-roster.mjs';
import {otpPeopleNames,CORRECTION_OTP_NAME} from '../shared/roster-correction.mjs';

// Amounts as the salary sheet shows them (salary-processing.jsx): paise only when an amount has some.
const inr=value=>{if(value===''||value===null||value===undefined)return '';const v=Math.round((Number(value)||0)*100)/100;return '₹'+(Number.isInteger(v)?v.toLocaleString('en-IN'):v.toLocaleString('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2}));};
// A difference carries its sign: + 1,250.00 / − 300.00; nothing changed is 0.00.
const signed=value=>{const v=Math.round((Number(value)||0)*100)/100,s=Math.abs(v).toLocaleString('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2});return v>0?'+ '+s:v<0?'− '+s:'0.00';};
const stamp=value=>value?new Date(value).toLocaleString('en-IN',{timeZone:'Asia/Kolkata',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',hour12:false}):'';
const shortDate=date=>date?String(date).slice(8,10)+'-'+String(date).slice(5,7)+'-'+String(date).slice(0,4):'';
const plural=(n,one,many)=>`${n} ${n===1?one:many}`;
const money=(key,label)=>({key,label,value:r=>r[key]??'',render:r=>inr(r[key])});
const DIFFERENCE={key:'difference',label:'Difference',value:r=>r.difference??'',render:r=>r.difference===undefined||r.difference===''?'':signed(r.difference)};
// The figures a person's line is compared on (RERUN_FIELDS), in the words of the salary sheet.
const FIELD={payableDays:'Payable days',otDays:'OT days',phDays:'PH days',phWorkedDays:'PH worked',present:'Present days',holidays:'Holidays',od:'OD days',paidLeave:'Paid leave',absent:'Absent days',
 gross:'Gross',mess:'Mess',deductions:'Deductions',net:'Net',exGratia:'Ex-gratia',toPay:'To pay'};
const MONEY=new Set(['gross','mess','deductions','net','exGratia','toPay']);
const figure=(field,value)=>value===null||value===undefined?'—':MONEY.has(field)?inr(value):String(value);
const changeText=c=>c.change==='added'?'New on the sheet':c.change==='removed'?'Off the sheet':c.fields.filter(f=>f.field!=='toPay').map(f=>`${FIELD[f.field]||f.field} ${figure(f.field,f.from)} → ${figure(f.field,f.to)}`).join(' · ')||'To pay only';
const toPayOf=(c,end)=>c.fields.find(f=>f.field==='toPay')?.[end]??null;
const DOES={rerun:'Re-run','no-change':'Kept: no change',skip:'Skipped','not-locked':'Not locked'};
const OUTCOME={done:'Re-run','no-change':'Kept: no change',skipped:'Skipped','not-locked':'Not locked',failed:'Failed','not-reached':'Not reached','':'Not re-run'};
// One colour per meaning, in both tables: green = a good outcome (re-run done, kept: no change), amber = something will change
// or needs attention but is no error (to be re-run, not locked, not re-run), red = skipped or failed (the app's error mark).
const TONE={done:'fr-locked','no-change':'fr-locked',rerun:'fr-open','not-locked':'fr-open',skip:'cr-said-bad',skipped:'cr-said-bad',failed:'cr-said-bad'};
const tone=key=>'fr-state '+(TONE[key]||'fr-open');
// A site the re-run does not change shows its saved pay as it is; what it would have changed is said in words only.
const notApplied=r=>{const n=Number(r.people)||0,d=Number(r.difference)||0;return n>0||d!==0?`Not applied: ${plural(n,'person','people')}, ${signed(d)}.`:'';};
const asSaved=r=>({...r,people:0,newToPay:r.oldToPay,difference:r.oldToPay===undefined||r.oldToPay===null||r.oldToPay===''?'':0,notApplied:notApplied(r)});
// The result PDF is sent after the run is done: read again at 4 s, 10 s and 25 s for who got it or why it failed.
const PDF_READS=[4000,6000,15000];
const CHANNEL={telegram:'Telegram',whatsapp:'WhatsApp'};
const KIND={cannot:'Cannot be fixed by the re-run',waiting:'Waiting fix: the re-run takes it in',later:'Later month: re-run it next'};
const sheetsNow=site=>(site.schemes||[]).filter(s=>s.calcNo).map(s=>`${s.calcNo} ${s.label} · ${s.stage}`);
const what=site=>site.action==='rerun'?(site.schemes||[]).filter(s=>s.calcNo).map(s=>s.reason).join(' ')||'The roster is locked again with today\'s rules. No sheet is saved yet: Office HR saves it as usual.':site.reason;
const lines=list=>list.map((text,i)=><React.Fragment key={i}>{i?<br/>:null}{text}</React.Fragment>);
// Where the run is: a site the run has not finished yet is the one it works on.
const where=data=>{
 const p=data.progress||{},done=Number(p.done)||0,of=Number(p.of)||0;
 if(!p.site)return of?`Starting · ${plural(of,'site','sites')}`:'Starting';
 const finished=data.status!=='running'||(data.result?.sites||[]).some(s=>s.site===p.site&&['done','failed','skipped'].includes(s.outcome));
 return `Site ${Math.min(finished?done:done+1,of)} of ${of} · ${p.site}`;
};

export default function SalaryRerun({ask,month,ReportSection,onChanged,onClose}){
 const [data,setData]=useState(null),[error,setError]=useState(''),[pollError,setPollError]=useState(''),[retry,setRetry]=useState(0),[busy,setBusy]=useState('');
 const [picked,setPicked]=useState(''),[reason,setReason]=useState(''),[otp,setOtp]=useState(''),[notice,setNotice]=useState('');
 const [pdfReads,setPdfReads]=useState(0),[now,setNow]=useState(()=>Date.now());
 const watched=useRef('');
 // On opening: the month's newest re-run, so one another person started (or one that finished) is shown with who and when.
 useEffect(()=>{let live=true;setData(null);setError('');
  ask(`/api/salary/rerun?month=${month}`).then(a=>{if(live)setData(a);}).catch(e=>{if(live)setError(e.message);});
  return()=>{live=false};},[month]);
 // Every 3 s only while previewing or running; a failed read keeps the last answer on screen and tries again.
 useEffect(()=>{
  if(!data?.id||!['previewing','running'].includes(data.status))return;
  let live=true;
  const timer=setTimeout(()=>{ask(`/api/salary/rerun?id=${data.id}`).then(a=>{if(live){setData(a);setPollError('');}}).catch(e=>{if(live){setPollError(e.message);setRetry(n=>n+1);}});},3000);
  return()=>{live=false;clearTimeout(timer);};
 },[data,retry]);
 // The page reads its sheets again once, when a run this panel watched is done.
 useEffect(()=>{
  if(!data?.id)return;
  if(data.status==='running')watched.current=data.id;
  else if(data.status==='done'&&watched.current===data.id){
   watched.current='';
   const done=(data.result?.sites||[]).filter(s=>s.outcome==='done'),numbers=done.flatMap(s=>(s.schemes||[]).map(x=>x.newCalcNo).filter(Boolean));
   onChanged?.(`Salary of ${data.monthLabel} re-run: ${plural(done.length,'site','sites')}${numbers.length?`, new sheets ${numbers.join(', ')} with RHR`:''}.`);
  }
 },[data]);
 // A done run whose result PDF is not yet reported: three more reads, then stop.
 const pdfPending=data?.status==='done'&&data.result&&!data.result.pdfSentTo&&!data.result.pdfError;
 useEffect(()=>{
  if(!pdfPending||pdfReads>=PDF_READS.length)return;
  let live=true;
  const timer=setTimeout(()=>{ask(`/api/salary/rerun?id=${data.id}`).then(a=>{if(live){setData(a);setPdfReads(n=>n+1);}}).catch(()=>{if(live)setPdfReads(n=>n+1);});},PDF_READS[pdfReads]);
  return()=>{live=false;clearTimeout(timer);};
 },[pdfPending,pdfReads,data?.id]);
 // A sent OTP: the screen says so when its time has passed.
 const otpUntil=data?.status==='sent'&&data.otp?.expiresAt?new Date(data.otp.expiresAt).getTime():0;
 useEffect(()=>{
  if(!otpUntil||otpUntil<=Date.now())return;
  const timer=setTimeout(()=>setNow(Date.now()),otpUntil-Date.now()+500);
  return()=>clearTimeout(timer);
 },[otpUntil]);
 const send=async(what,url,body,after,refused)=>{
  setBusy(what);setError('');setNotice('');
  try{after(await ask(url,{method:'POST',body:JSON.stringify(body)}));}
  catch(e){setError(e.message);refused?.();if(data?.id)ask(`/api/salary/rerun?id=${data.id}`).then(setData).catch(()=>{});}
  finally{setBusy('');}
 };
 const preview=()=>send('preview','/api/salary/rerun/preview',{month},a=>{setPicked('');setOtp('');setPdfReads(0);setData({id:a.id,month,monthLabel:monthLabel(month),status:a.status,progress:{}});});
 const working=['previewing','running'].includes(data?.status);
 const view=data?.preview||null,sites=view?.sites||[],rerun=sites.filter(s=>s.action==='rerun');
 const site=sites.find(s=>s.site===picked)||rerun[0]||sites[0]||null;
 const previewButton=<button type="button" className="cr-run" disabled={Boolean(busy)||working} onClick={()=>void preview()}>{busy==='preview'?'Starting…':working&&data.status==='previewing'?'Previewing…':'Preview re-run'}</button>;

 // Step 1: one line per site.
 const siteColumns=[{key:'site',label:'Site',value:r=>r.site},
  {key:'locked',label:'Roster locked',value:r=>r.total?'':r.lockedAt?stamp(r.lockedAt):'Not locked',render:r=>r.total?'':r.lockedAt?<span>{stamp(r.lockedAt)}{r.lockedBy&&<span className="cr-sub">{r.lockedBy}</span>}</span>:'Not locked'},
  {key:'sheets',label:'Sheets now',value:r=>r.total?'':sheetsNow(r).join(', ')||'No sheet saved',render:r=>r.total?'':sheetsNow(r).length?lines(sheetsNow(r)):'No sheet saved'},
  {key:'does',label:'What the re-run does / why skipped',value:r=>r.total?'':`${DOES[r.action]||r.action}: ${[what(r),r.notApplied].filter(Boolean).join(' ')}`,render:r=>r.total?'':<span><strong className={tone(r.action)}>{DOES[r.action]||r.action}</strong><span className="cr-sub">{[what(r),r.notApplied].filter(Boolean).join(' ')}</span></span>},
  {key:'people',label:'People changed',value:r=>r.people??''},money('oldToPay','To pay now'),money('newToPay','To pay after'),DIFFERENCE];
 const sum=(list,key)=>list.reduce((t,s)=>t+(Number(s[key])||0),0);
 const siteRows=sites.length?[...sites.map(s=>s.action==='rerun'?s:asSaved(s)),{total:true,site:`Total · ${plural(rerun.length,'site','sites')} to re-run`,people:view.people,oldToPay:sum(rerun,'oldToPay'),newToPay:sum(rerun,'newToPay'),difference:view.difference}]:[];
 // Step 2: the people of the site whose figures change, scheme by scheme.
 const people=site?(site.schemes||[]).filter(s=>s.calcNo).flatMap(s=>(s.changes||[]).map(c=>({...c,scheme:s.label,key:s.scheme+'|'+c.number,oldToPay:toPayOf(c,'from'),newToPay:toPayOf(c,'to'),difference:Math.round(((toPayOf(c,'to')||0)-(toPayOf(c,'from')||0))*100)/100}))):[];
 const peopleColumns=[{key:'employeeId',label:'Employee ID',value:r=>r.employeeId||''},{key:'name',label:'Name',value:r=>r.name},{key:'scheme',label:'Scheme',value:r=>r.scheme||''},
  {key:'change',label:'What changes',value:r=>r.total?'':changeText(r)},money('oldToPay','To pay now'),money('newToPay','To pay after'),DIFFERENCE];
 const peopleRows=people.length?[...people,{total:true,key:'total',name:`Total · ${plural(people.length,'line','lines')}`,oldToPay:sum(people,'oldToPay'),newToPay:sum(people,'newToPay'),difference:Math.round((sum(people,'newToPay')-sum(people,'oldToPay'))*100)/100}]:[];
 // Step 3: what the re-run cannot fix, the fixes that wait for it and the later months it does not touch.
 const notes=site?[
  ...(site.action==='skip'?[{kind:'cannot',what:site.reason}]:[]),
  ...(site.noScheme||[]).map(p=>({kind:'cannot',employeeId:p.employeeId,name:p.name,what:`No salary scheme: ${p.payableDays} payable days are not paid. Give a scheme under "Scheme not set".`})),
  ...(site.schemes||[]).flatMap(s=>(s.problems||[]).map(p=>({kind:'cannot',employeeId:p.employeeId,name:p.name,what:`${s.label}: ${p.problem}`}))),
  ...(site.waiting||[]).map(w=>({kind:'waiting',employeeId:w.number?idLabel('CMPL',w.number):'',name:w.name,date:w.date,what:w.what+(w.takenBack?' · taken back: it drops out':''),by:w.by,at:w.at,sanctionedBy:w.sanctionedBy})),
  ...(site.laterMonths||[]).map(m=>({kind:'later',what:`${monthLabel(m)} was locked or saved on this month's old figures`})),
 ].map((r,i)=>({...r,key:i})):[];
 const noteColumns=[{key:'kind',label:'Kind',value:r=>KIND[r.kind]},{key:'employeeId',label:'Employee ID',value:r=>r.employeeId||''},{key:'name',label:'Name',value:r=>r.name||''},
  {key:'date',label:'Date',value:r=>shortDate(r.date)},{key:'what',label:'What',value:r=>r.what||''},{key:'by',label:'By',value:r=>r.by||''},{key:'at',label:'When',value:r=>stamp(r.at)},{key:'sanctionedBy',label:'Sanctioned by',value:r=>r.sanctionedBy||''}];
 // The result, per site: what happened and the new SC numbers.
 const result=data?.result?.sites||[];
 const resultSheets=r=>(r.schemes||[]).filter(s=>s.oldCalcNo).map(s=>s.newCalcNo?`${s.label}: ${s.oldCalcNo} → ${s.newCalcNo}, with RHR`:s.action==='keep'?`${s.label}: ${s.oldCalcNo} kept: no change`:`${s.label}: ${s.oldCalcNo}`);
 const resultRows=result.map(r=>r.outcome==='done'?r:asSaved(r));
 const resultColumns=[{key:'site',label:'Site',value:r=>r.site},{key:'outcome',label:'What happened',value:r=>OUTCOME[r.outcome]??r.outcome,render:r=><strong className={tone(r.outcome)}>{OUTCOME[r.outcome]??r.outcome}</strong>},
  {key:'sheets',label:'Sheets (old → new SC)',value:r=>resultSheets(r).join(', ')||'No sheet saved',render:r=>resultSheets(r).length?lines(resultSheets(r)):'No sheet saved'},
  {key:'people',label:'People changed',value:r=>r.people??''},money('oldToPay','To pay before'),money('newToPay','To pay now'),DIFFERENCE,{key:'reason',label:'Why',value:r=>[r.reason,r.notApplied,r.outcome==='done'?laterMonthsNote(r.laterMonths):''].filter(Boolean).join(' ')}];
 const freshOtp=data?.otp&&data.status==='sent'?data.otp:null;
 const otpExpired=Boolean(freshOtp?.expiresAt)&&new Date(freshOtp.expiresAt).getTime()<=Math.max(now,Date.now());
 // Asking for an OTP needs a preview at most previewMinutes old. Once an OTP is sent, its box stays until that OTP's own
 // 10 minutes pass, whatever the preview's age: the server takes it.
 const otpLive=Boolean(freshOtp)&&!otpExpired;
 const previewMinutes=data?.previewMinutes||RERUN_PREVIEW_MINUTES;
 return <>
  <div className="am-form">
   <h2>Re-run salary for the month · {monthLabel(month)}</h2>
   <p className="am-note">A fix made while the roster is locked for salary waits (Present / Absent, PH Master, single punch, leave). The re-run works out every locked roster of the month again with today's rules, and each salary sheet on it. Preview re-run changes nothing. Then one OTP of {CORRECTION_OTP_NAME} re-runs the sites one by one: a sheet whose figures change gets a new SC number and goes to RHR and the Director again. A site whose bank file went to the bank is never re-run.</p>
   <div className="am-actions">{previewButton}{onClose&&<button type="button" onClick={onClose}>Close</button>}</div>
   {!data&&!error&&<p className="cr-progress" role="status">Reading the re-run of {monthLabel(month)}…</p>}
   {data&&!data.id&&<p className="am-note">No re-run of {monthLabel(month)} yet.</p>}
   {data?.id&&data.requestedBy&&<p className="am-note">Asked by {data.requestedBy} · {stamp(data.requestedAt)}{data.previewedAt?` · previewed ${stamp(data.previewedAt)}`:''}{data.otp?` · OTP asked by ${data.otp.askedBy} · ${stamp(data.otp.askedAt)}`:''}{data.usedAt?` · run with the OTP entered by ${otpPeopleNames([data.usedBy])||data.usedBy} · ${stamp(data.usedAt)}`:''}{data.finishedAt?` · finished ${stamp(data.finishedAt)}`:''}</p>}
   {working&&<p className="cr-progress" role="status">{data.status==='previewing'?'Working out the preview':'Re-running'} · {where(data)}</p>}
   {data?.status==='lapsed'&&<p className="cr-refused">Too many wrong OTPs: this re-run lapsed. Preview again and ask for a new OTP.</p>}
   {data?.status==='stopped'&&<p className="cr-refused">The re-run stopped. {data.result?.note||''}</p>}
   {pollError&&<p className="cr-error" role="alert">{pollError}</p>}
   {notice&&<p className="am-notice" role="status">{notice}</p>}
   {error&&<p className="cr-error" role="alert">{error}</p>}
  </div>
  {view&&<>
   <ReportSection key="srr-sites" reportKey="Salary re-run sites" title={`Step 1 · Re-run · Sites · ${view.monthLabel||monthLabel(month)}`} category="salary-rerun-sites" recordDateFilter={false}
    description={`What a re-run would do at each site, as worked out at ${stamp(data.previewedAt)}. To pay now is the saved sheets; to pay after, the sheets worked out again. Press a site for its people.`}
    rows={siteRows} columns={siteColumns} rowKey={r=>r.total?'total':r.siteKey||r.site} isTotalRow={r=>Boolean(r.total)}
    rowClassName={r=>r.total?'tt-total':r.site===site?.site?'report-row-picked':''} onRowClick={r=>{if(!r.total)setPicked(r.site);}} emptyMessage="No site."/>
   {site&&<ReportSection key={'srr-people-'+site.site} reportKey="Salary re-run people" title={`Step 2 · Re-run · People of ${site.site}`} category="salary-rerun-people" recordDateFilter={false}
    description={site.action==='rerun'?'Each person whose salary figures change, scheme by scheme: the figure now → after the re-run.'
     :`This site is not re-run (${DOES[site.action]||site.action}): these changes are NOT applied and the saved pay stays as it is. Why: ${site.reason||'—'} Below is what a re-run would have changed, person by person.`}
    rows={peopleRows} columns={peopleColumns} rowKey={r=>r.key} isTotalRow={r=>Boolean(r.total)} rowClassName={r=>r.total?'tt-total':''}
    emptyMessage={sheetsNow(site).length?'Nobody\'s salary figures change at this site.':'No sheet is saved at this site, so no one\'s pay is listed.'}/>}
   {site&&<ReportSection key={'srr-notes-'+site.site} reportKey="Salary re-run notes" title={`Step 3 · Re-run · What the re-run cannot fix · ${site.site}`} category="salary-rerun-notes" recordDateFilter={false}
    description="What stays wrong after the re-run and why, the fixes made while the roster was locked that the re-run takes in, and the later months already locked or saved: re-run it next."
    rows={notes} columns={noteColumns} rowKey={r=>r.key} emptyMessage="Nothing: no fix waits, nothing is left out and no later month is locked."/>}
  </>}
  {view&&['previewed','sent'].includes(data.status)&&<div className="am-form">
   <h2>Re-run with the OTP of {CORRECTION_OTP_NAME}</h2>
   {!rerun.length?<p className="am-note">No site of this preview is to be re-run: nothing would change.</p>
    :!data.previewFresh&&!otpLive?<><p className="cr-refused">The preview is more than {previewMinutes} minutes old. Preview again.</p><div className="am-actions">{previewButton}</div></>
    :<>
     <p className="am-note">{plural(rerun.length,'site','sites')} to re-run ({view.rerunSites.join(', ')}) · {plural(view.people,'person changes','people change')} · to pay {signed(view.difference)}. The OTP goes only to {CORRECTION_OTP_NAME} (either may give it), is valid 10 minutes and is used once. An OTP is asked on a preview at most {previewMinutes} minutes old.</p>
     {!freshOtp&&<><label>Why is the month re-run? (at least {RERUN_REASON_MIN} letters)<input value={reason} maxLength={500} onChange={e=>setReason(e.target.value)} placeholder="e.g. PH rule of 5 Dec applied to November"/></label>
      <div className="am-actions"><button type="button" className="cr-run" disabled={Boolean(busy)||reason.trim().length<RERUN_REASON_MIN} onClick={()=>void send('otp','/api/salary/rerun/otp',{id:data.id,reason},a=>{setOtp('');setData(d=>({...d,status:a.status,reason:a.reason,otp:{...(d.otp||{}),askedAt:new Date().toISOString(),sentTo:a.sentTo,channels:a.channels,expiresAt:a.expiresAt}}));ask(`/api/salary/rerun?id=${data.id}`).then(setData).catch(()=>{});})}>{busy==='otp'?'Sending…':'Send OTP to Mohit / Manish Chadda'}</button></div></>}
     {freshOtp&&<>
      <p className="am-note">OTP sent to {otpPeopleNames(freshOtp.sentTo)||freshOtp.sentTo.join(', ')} on {(freshOtp.channels||[]).map(c=>CHANNEL[c]||c).join(' / ')||'Telegram'}{freshOtp.askedBy?`, asked by ${freshOtp.askedBy}`:''}, for: {data.reason}. It is valid until {stamp(freshOtp.expiresAt)}. The person who asked, or {CORRECTION_OTP_NAME}, enters it here.</p>
      {otpExpired&&<p className="cr-refused" role="alert">This OTP has expired. Send a new OTP.</p>}
      <label>OTP (6 digits)<input inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={otp} onChange={e=>setOtp(e.target.value.replace(/\D/g,''))}/></label>
      <div className="am-actions"><button type="button" className="cr-run" disabled={Boolean(busy)||otp.length!==6} onClick={()=>void send('verify','/api/salary/rerun/otp/verify',{id:data.id,otp},a=>{setOtp('');watched.current=a.id;setData(d=>({...d,status:a.status,progress:{}}));},()=>setOtp(''))}>{busy==='verify'?'Checking…':'Re-run now'}</button>
       {data.previewFresh&&<button type="button" disabled={Boolean(busy)} onClick={()=>void send("otp",'/api/salary/rerun/otp',{id:data.id,reason:data.reason},a=>{setOtp('');setNotice(`A new OTP was sent to ${otpPeopleNames(a.sentTo)||a.sentTo.join(', ')}.`);ask(`/api/salary/rerun?id=${data.id}`).then(setData).catch(()=>{});})}>Send a new OTP</button>}</div>
      {/* A wrong OTP is said here, beside the box, as well as at the top of the panel. */}
      {error&&<p className="cr-error" role="alert">{error}</p>}</>}
    </>}
  </div>}
  {result.length>0&&<>
   {(data.status==='done'||(data.status==='stopped'&&(data.result.pdfSentTo||data.result.pdfError)))&&<p className={data.result.pdfError?'cr-refused':'am-notice'} role="status">{data.result.pdfError?`The result PDF could not be sent: ${data.result.pdfError}`:data.result.pdfSentTo?`The result PDF went on Telegram to ${plural(data.result.pdfSentTo.length,'person','people')}.`:pdfReads>=PDF_READS.length?'Check Telegram for the result PDF.':'The result PDF is being sent on Telegram.'}</p>}
   <ReportSection key="srr-result" reportKey="Salary re-run result" title={`Step 4 · Re-run · Result · ${data.monthLabel}`} category="salary-rerun-result" recordDateFilter={false}
    description="What the re-run did at each site: the new SC numbers (with RHR, then the Director), a sheet kept because nothing changed, or why a site was skipped or failed. A site skipped, failed or not reached is left exactly as it was."
    rows={resultRows} columns={resultColumns} rowKey={r=>r.siteKey||r.site} emptyMessage="No site yet."/>
  </>}
 </>;
}

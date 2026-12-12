// Finance bank file, hold salary ledger and release bank file, payroll steps 11, 12 and 13 (owner, 29 Nov 2026): three
// tabs of Salary Processing for the opened location and month, drawn from his deck.
//  - Bank file (step 11): Employee ID, Account No., Name, Amount, IFSC Code and the match check; Finance exports to Excel.
//  - Hold salary ledger (step 12): the salaries still on hold after the Director's approval; RHR presses Release, the
//    Director gets the OTP on Telegram with the hold remark, RHR enters it.
//  - Released hold salaries (step 13): only the salaries released with a Director's OTP, in a bank file of their own.
// Rule: shared/salary-bank.mjs; routes: server/routes/salary-bank.mjs and server/routes/salary-approval.mjs.
import React,{useEffect,useState} from 'react';
import {BANK_KINDS,bankFileSheets,bankFileName,financeScopes} from '../shared/salary-bank.mjs';
import {subTotal} from '../shared/salary-approval.mjs';
import {monthLabel} from '../shared/final-roster.mjs';
import {buildXlsxSheetsWorkbook} from '../shared/report-xlsx.mjs';
import {downloadBlob} from './download-history.mjs';
import {PersonSearch,personMatches} from './salary-search.jsx';
import {RUN_SCHEME_LABEL} from '../shared/salary-calc.mjs';
import {waitingFixesNote} from '../shared/salary-rerun.mjs';

const inr=value=>value===''||value===null||value===undefined?'':'₹'+Math.round(Number(value)||0).toLocaleString('en-IN');
const stamp=value=>value?new Date(value).toLocaleString('en-IN',{timeZone:'Asia/Kolkata',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',hour12:false}):'';
const money=(key,label)=>({key,label,value:r=>r[key]??'',render:r=>inr(r[key])});
const plural=(count,one,many)=>count===1?one:many;
const heldBy=hold=>hold.auto?'System':hold.role==='Director'?'Dir.':hold.role;
// Builds the Excel from the lines the server gave this once, and saves it.
const saveFile=file=>downloadBlob(buildXlsxSheetsWorkbook(`${BANK_KINDS[file.kind].label} ${file.fileNo}`,bankFileSheets(file,{stamp})),bankFileName(file),{title:`${BANK_KINDS[file.kind].label} ${file.fileNo} · ${file.site}`});

// Steps 11 and 13: the bank file of one kind as it waits, the match check, the export, and the files exported before.
export function BankFile({ask,site,month,scheme,kind,ReportSection,onChanged}){
 const label=RUN_SCHEME_LABEL[scheme]||'';
 const [data,setData]=useState(null),[error,setError]=useState(''),[busy,setBusy]=useState('');
 useEffect(()=>{let live=true;
  ask(`/api/salary/bank?site=${encodeURIComponent(site.site)}&month=${month}&scheme=${scheme}&kind=${kind}`).then(a=>{if(live){setData(a);setError('');}}).catch(e=>{if(live)setError(e.message);});
  return()=>{live=false};},[]);
 const info=BANK_KINDS[kind];
 if(error&&!data)return <p className="cr-error" role="alert">{error}</p>;
 if(!data)return <p className="cr-progress" role="status">Reading the bank file of {site.site}…</p>;
 const {run,rows,check,files}=data,finance=data.role.finance;
 const act=async(what,url,body,done)=>{
  setBusy(what);setError('');
  try{const {file}=await ask(url,{method:'POST',body:JSON.stringify(body)});saveFile(file);onChanged(done(file));}
  catch(e){setError(e.message);}finally{setBusy('');}
 };
 const columns=[{key:'employeeId',label:'Employee ID',value:r=>r.employeeId||''},{key:'accountNo',label:'Account No.',value:r=>r.accountNo||''},{key:'name',label:'Name',value:r=>r.name},money('amount','Amount'),{key:'ifsc',label:'IFSC Code',value:r=>r.ifsc||''}];
 const fileColumns=[{key:'fileNo',label:'File no.',value:r=>r.fileNo},{key:'calcNo',label:'Calc no.',value:r=>r.calcNo},{key:'employees',label:'Employees in file',value:r=>r.employees},money('total','Bank file total'),money('expectedTotal',info.expected),
  {key:'exportedBy',label:'Exported by',value:r=>r.exportedBy},{key:'exportedAt',label:'Exported on',value:r=>stamp(r.exportedAt)},{key:'downloads',label:'Times taken',value:r=>r.downloads},
  {key:'action',label:'Action',value:()=>'',render:r=>finance?<button type="button" disabled={Boolean(busy)} onClick={event=>{event.stopPropagation();void act('again'+r.fileNo,'/api/salary/bank/download',{fileNo:r.fileNo},file=>`${file.fileNo} downloaded again (${file.downloads} times in all). The Excel file is in Downloads.`);}}>{busy==='again'+r.fileNo?'Preparing…':'Download again'}</button>:''}];
 const who=data.financeLogins.length?data.financeLogins.map(person=>person.name).join(', '):'';
 const exported=files.filter(file=>!run||file.calcNo===run.calcNo);
 return <>
  {run&&check&&(rows.length>0||!exported.length)&&<div className="cr-summary" aria-label="Summary">
   <span><strong>{inr(check.expectedTotal)}</strong> {info.expected.toLowerCase()}</span><span><strong>{inr(check.total)}</strong> bank file total</span><span><strong>{check.employees}</strong> {plural(check.employees,'employee','employees')} in file</span>
   <span className={'fr-state '+(check.ok?'fr-locked':'fr-open')}>{check.ok?'Amounts match':rows.length?'Blocked':'Nothing waiting'}</span>
   <span>{run.calcNo} · approved by {run.approvedBy} · {stamp(run.approvedAt)}</span>
  </div>}
  {run&&check&&!rows.length&&exported.length>0&&<div className="cr-summary" aria-label="Summary">
   <span><strong>{inr(exported.reduce((total,file)=>total+file.total,0))}</strong> exported</span><span><strong>{exported.reduce((total,file)=>total+file.employees,0)}</strong> {plural(exported.reduce((total,file)=>total+file.employees,0),'employee','employees')} in {exported.length} {plural(exported.length,'file','files')}</span>
   <span className="fr-state fr-locked">Nothing waiting</span>
   <span>{run.calcNo} · approved by {run.approvedBy} · {stamp(run.approvedAt)}</span>
  </div>}
  {/* A warning, not a stop: fixes made on the locked roster reach pay only by the re-run of the month. */}
  {data.waitingFixes>0&&<p className="cr-refused" role="status">{waitingFixesNote(data.waitingFixes,data.waitingPaid)}</p>}
  {data.refusal&&!rows.length&&!exported.length&&<p className="am-note">{data.refusal}</p>}
  {run&&check&&rows.length>0&&<p className={check.ok?'am-notice':'cr-refused'} role="status">Match check · {check.line}</p>}
  {kind==='main'&&run?.status==='approved'&&(data.onHold>0||data.nothingToPay>0)&&<p className="am-note">{data.onHold>0?`${data.onHold} ${plural(data.onHold,'salary was','salaries were')} on hold at the approval and ${plural(data.onHold,'is','are')} not in this file: ${plural(data.onHold,'it waits','they wait')} in the Hold salary ledger. `:''}{data.nothingToPay>0?`${data.nothingToPay} ${plural(data.nothingToPay,'salary has','salaries have')} nothing to pay (₹0 or less) and ${plural(data.nothingToPay,'is','are')} in no bank file.`:''}</p>}
  <ReportSection key={'sb-'+kind} reportKey={'Salary bank file '+kind} title={`Step ${info.step} · ${info.title} · ${label} · ${site.site} · ${monthLabel(month)}`} category={'salary-bank-'+kind} recordDateFilter={false}
   description={kind==='main'?'Bank details only: ID, account, name, amount and IFSC. No salary breakup; held salaries are left out. The amount is To pay (net payment + ex-gratia). The whole account number is in the exported Excel file.'
    :'Only salaries released from the hold salary ledger with a Director\'s OTP appear here. No salary breakup. The whole account number is in the exported Excel file.'}
   rows={rows.length?[...rows,{total:true,number:'total',name:'Total',amount:check.total}]:[]} columns={columns} rowKey={r=>r.number} rowClassName={r=>r.total?'tt-total':''} isTotalRow={r=>Boolean(r.total)}
   emptyMessage={exported.length?`Nothing is waiting. ${exported[0].fileNo} was exported by ${exported[0].exportedBy} on ${stamp(exported[0].exportedAt)}.`:info.empty}/>
  {error&&<p className="cr-error" role="alert">{error}</p>}
  {rows.length>0&&<div className="am-form">
   <h2>Export for bank upload</h2>
   {finance?<div className="am-actions"><button type="button" className="cr-run" disabled={Boolean(busy)||!data.can.export} onClick={()=>void act('export','/api/salary/bank/export',{site:site.site,month,scheme,kind,calcNo:run.calcNo},
     file=>`${file.fileNo} exported for ${site.site}, ${monthLabel(month)}: ${file.employees} ${plural(file.employees,'employee','employees')}, ${inr(file.total)}. The Excel file is in Downloads.`)}>{busy==='export'?'Exporting…':'Export to Excel'}</button></div>
    :<p className="am-note">Only a Finance login of this location exports the bank file{who?`: ${who}`:'. No Finance login is named for this location yet; an MIS administrator names it below'}.</p>}
   <p className="am-note">{data.can.export||!finance?'The file gets its number and is kept in the approval trail. Each salary is in one bank file only; a file can be downloaded again and that is recorded too.':data.refusal}</p>
  </div>}
  {files.length>0&&<ReportSection key={'sb-files-'+kind} reportKey={'Salary bank files '+kind} title={`${info.label}: files exported · ${label} · ${site.site} · ${monthLabel(month)}`} category={'salary-bank-files-'+kind} recordDateFilter={false}
   description="Every file Finance exported for this location and month." rows={files} columns={fileColumns} rowKey={r=>r.fileNo} emptyMessage=""/>}
  {kind==='main'&&data.role.administrator&&<FinanceLogins ask={ask}/>}
 </>;
}

// Step 12: the hold salary ledger of the approved sheet, on the RHR screen.
export function HoldLedger({ask,site,month,scheme,ReportSection,onChanged,said=''}){
 const label=RUN_SCHEME_LABEL[scheme]||'';
 const [data,setData]=useState(null),[error,setError]=useState(''),[done,setDone]=useState(''),[busy,setBusy]=useState(''),[turn,setTurn]=useState(0),[picked,setPicked]=useState(''),[otp,setOtp]=useState('');
 // "Search employee ID or name" (owner's deck, step 12): narrows the lines shown only.
 const [query,setQuery]=useState('');
 useEffect(()=>{let live=true;
  ask(`/api/salary/ledger?site=${encodeURIComponent(site.site)}&month=${month}&scheme=${scheme}`).then(a=>{if(live){setData(a);setError('');}}).catch(e=>{if(live)setError(e.message);});
  return()=>{live=false};},[turn]);
 if(error&&!data)return <p className="cr-error" role="alert">{error}</p>;
 // A salary was released with the OTP: the page reads everything again, and the result stands here, where the box was.
 const result=said&&!done?<p className="am-notice sa-otp-result" role="status"><strong>{said}</strong> Nothing more needs to be done.</p>:null;
 if(!data)return <>{result}<p className="cr-progress" role="status">Reading the hold salary ledger of {site.site}…</p></>;
 if(!data.run||data.run.status!=='approved')return <p className="am-note">{data.run?`${data.run.calcNo} is ${String(data.run.stage||'').toLowerCase()}. `:`Office HR has not saved the ${label} salary calculation of ${site.site} for ${monthLabel(month)} yet. `}After the Director's approval every held salary moves to this ledger. Until then a hold is placed and released on Review and approval.</p>;
 const {run,rows,summary:s,released,can}=data,shown=rows.filter(row=>personMatches(row,query)),filtered=shown.length!==rows.length,total=subTotal(shown);
 const chosen=rows.find(r=>r.number===picked),request=chosen?data.requests.find(r=>r.number===chosen.number):null;
 const send=async(what,url,body,after)=>{
  setBusy(what);setError('');setDone('');
  try{await after(await ask(url,{method:'POST',body:JSON.stringify(body)}));}
  catch(e){setError(e.message);}finally{setBusy('');}
 };
 const askOtp=message=>send('ask','/api/salary/review/otp',{site:site.site,month,scheme,calcNo:run.calcNo,purpose:'ledger',number:chosen.number},()=>{setDone(message);setOtp('');setTurn(n=>n+1);});
 const columns=[{key:'employeeId',label:'Employee ID',value:r=>r.employeeId||''},{key:'name',label:'Name',value:r=>r.name,render:r=>r.total?r.name:<span>{r.name}<span className="cr-sub">{r.designation}</span></span>},
  money('gross','Gross salary'),money('deductions','Total deduction'),money('net','Net payment'),money('exGratia','Ex-gratia'),money('toPay','To pay'),
  {key:'remark',label:'Hold remark',value:r=>r.total?'':`${r.hold.remark} (${heldBy(r.hold)})`,render:r=>r.total?'':<span>{r.hold.remark} ({heldBy(r.hold)})<span className="cr-sub">{r.hold.auto?'at the approval by ':''}{r.hold.by} · {stamp(r.hold.at)}</span></span>},
  {key:'bank',label:'Bank account in salary master',value:r=>r.total?'':r.bankReady?r.paidTo:'Not entered',render:r=>r.total?'':r.bankReady?r.paidTo:<span className="fr-state fr-open">Not entered</span>},
  {key:'action',label:'Action',value:r=>r.total?'':'Held',render:r=>r.total?'':<span><span className="fr-state fr-open">Held</span>{can.release&&<span className="cr-sub">Press to release (OTP)</span>}</span>}];
 const releasedColumns=[{key:'employeeId',label:'Employee ID',value:r=>r.employeeId},{key:'name',label:'Name',value:r=>r.name},money('amount','To pay'),{key:'releasedAt',label:'Released on',value:r=>stamp(r.releasedAt)},
  {key:'fileNo',label:'Bank file',value:r=>r.fileNo||'Waiting for Finance',render:r=><span className={'fr-state '+(r.fileNo?'fr-locked':'fr-open')}>{r.fileNo||'Waiting for Finance'}</span>}];
 return <>
  <div className="cr-summary" aria-label="Summary">
   <span><strong>{s.onHold}</strong> on hold</span><span><strong>{s.heldByRhr}</strong> held by RHR</span><span><strong>{s.heldByDirector}</strong> held by Director</span><span><strong>{inr(s.holdAmount)}</strong> amount on hold</span>
   <span className="fr-state fr-locked">{run.calcNo} · approved by {run.approvedBy} · {stamp(run.approvedAt)}</span>
  </div>
  {done&&<p className="am-notice" role="status">{done}</p>}
  {rows.length>0&&<PersonSearch query={query} setQuery={setQuery} shown={shown.length} total={rows.length}/>}
  <ReportSection key="sb-ledger" reportKey="Hold salary ledger" title={`Step 6 · RHR: hold salary ledger · ${label} · ${site.site} · ${monthLabel(month)}`} category="salary-hold-ledger" recordDateFilter={false}
   description="Held salaries land here after the Director's approval. RHR presses Release: the Director gets an OTP on Telegram with the hold remark. RHR enters the Director's OTP and the salary goes to Finance in the next bank file."
   rows={shown.length?[...shown,{total:true,number:'total',name:filtered?`Sub total · ${shown.length} shown of ${rows.length} on hold`:`Sub total · ${rows.length} on hold`,...total}]:[]} columns={columns} rowKey={r=>r.number} isTotalRow={r=>Boolean(r.total)}
   rowClassName={r=>r.total?'tt-total':'fr-has-open '+(r.number===picked?'report-row-picked':'')} onRowClick={can.release?r=>{if(!r.total){setPicked(r.number);setOtp('');setError('');setDone('');}}:null} emptyMessage={rows.length?'No held salary matches the search.':'No salary is on hold.'}/>
  <p className="am-note">Ledger · Held {s.held} · {inr(s.heldAmount)} · Released {s.released}{s.released?` · ${inr(s.releasedAmount)}`:''} · Pending release {s.onHold} · {inr(s.holdAmount)}</p>
  {chosen&&can.release&&<div className="am-form">
   <h2>{chosen.employeeId} {chosen.name} · to pay {inr(chosen.toPay)}</h2>
   <p className="am-note">On hold by {chosen.hold.auto?'the system at the approval by ':''}{chosen.hold.by}{chosen.hold.auto?'':` (${chosen.hold.role})`} since {stamp(chosen.hold.at)}: {chosen.hold.remark}</p>
   {!chosen.bankReady&&<p className="cr-refused">The salary master has no bank account no. or IFSC for {chosen.name}. Office HR enters it first (Salary master); then the salary is released.</p>}
   {chosen.bankReady&&<div className="fr-unlock">
    {!request&&<><p className="am-note">It will be paid to {chosen.paidTo}, as the salary master holds it today.</p>
     <div className="am-actions"><button type="button" disabled={Boolean(busy)} onClick={()=>void askOtp('The OTP to release this salary was sent to the Directors.')}>{busy==='ask'?'Sending…':'Release (OTP): send the OTP to the Director'}</button>
      <button type="button" onClick={()=>setPicked('')}>Close</button></div></>}
    {request&&<><p className="am-note">OTP sent to {request.sentTo.join(', ')} on {request.channels.join(' / ')||'Telegram'}, with the hold remark and the account ({request.paidTo}). It is valid until {stamp(request.expiresAt)}.</p>
     <label>Director's OTP<input inputMode="numeric" maxLength={6} value={otp} onChange={e=>setOtp(e.target.value.replace(/\D/g,''))}/></label>
     <div className="am-actions"><button type="button" className="cr-run" disabled={Boolean(busy)||otp.length!==6} onClick={()=>void send('verify','/api/salary/review/otp/verify',{id:request.id,otp},a=>onChanged(`Salary of ${a.name} released from the hold salary ledger (${inr(a.toPay)}). It goes to Finance in the next bank file (Released hold salaries).`))}>{busy==='verify'?'Checking…':'Release with OTP'}</button>
      <button type="button" disabled={Boolean(busy)} onClick={()=>void askOtp('A new OTP was sent to the Directors.')}>Send a new OTP</button>
      <button type="button" disabled={Boolean(busy)} onClick={()=>void send('cancel','/api/salary/review/otp/cancel',{id:request.id},()=>{setDone('The OTP request was cancelled. The OTP no longer works; the salary stays on hold.');setOtp('');setTurn(n=>n+1);})}>{busy==='cancel'?'Cancelling…':'Cancel this request'}</button></div></>}
   </div>}
  </div>}
  {result}
  {!can.release&&rows.length>0&&<p className="am-note">A held salary is released by the RHR or a Director of the location, with a Director's OTP{data.directors.length?` (${data.directors.join(', ')})`:''}.</p>}
  {error&&<p className="cr-error" role="alert">{error}</p>}
  {released.length>0&&<ReportSection key="sb-released" reportKey="Released from the hold salary ledger" title={`Released from the ledger · ${site.site} · ${monthLabel(month)}`} category="salary-hold-released" recordDateFilter={false}
   description="Salaries released with a Director's OTP since the approval, and the bank file each went into." rows={released} columns={releasedColumns} rowKey={r=>r.number} emptyMessage=""/>}
 </>;
}

// The Finance logins, named by an MIS administrator: for a site, a region or All sites, as approvers are named.
function FinanceLogins({ask}){
 const [data,setData]=useState(null),[rows,setRows]=useState([]),[busy,setBusy]=useState(false),[error,setError]=useState(''),[done,setDone]=useState('');
 const load=()=>ask('/api/salary/finance').then(a=>{setData(a);setRows(a.entries.map(entry=>({scope:entry.scope,login:entry.login})));setError('');}).catch(e=>setError(e.message));
 useEffect(()=>{void load();},[]);
 if(!data)return error?<p className="cr-error" role="alert">{error}</p>:null;
 const scopes=financeScopes(),set=(index,key,value)=>setRows(list=>list.map((row,at)=>at===index?{...row,[key]:value}:row));
 const save=async()=>{
  setBusy(true);setError('');setDone('');
  try{const saved=await ask('/api/salary/finance',{method:'PUT',body:JSON.stringify({list:rows.filter(row=>row.login)})});setDone(`Finance logins saved: ${saved.saved} in all${saved.added.length?`, added ${saved.added.join(', ')}`:''}${saved.removed.length?`, removed ${saved.removed.join(', ')}`:''}.`);await load();}
  catch(e){setError(e.message);}finally{setBusy(false);}
 };
 return <div className="am-form">
  <h2>Finance logins (MIS administrator)</h2>
  <p className="am-note">Finance receives the bank sheet only. A login named here sees the Bank file and Released hold salaries tabs of its locations and exports them; it sees no salary sheet, master or review.</p>
  {rows.map((row,index)=><div className="am-grid" key={index}>
   <label>Location<select value={row.scope} onChange={e=>set(index,'scope',e.target.value)}>{scopes.map(scope=><option key={scope.value} value={scope.value}>{scope.label}</option>)}</select></label>
   <label>MIS login<select value={row.login} onChange={e=>set(index,'login',e.target.value)}><option value="">Choose…</option>{data.logins.map(login=><option key={login.login} value={login.login}>{login.name} · {login.login}</option>)}</select></label>
   <label> <button type="button" onClick={()=>setRows(list=>list.filter((_,at)=>at!==index))}>Remove</button></label>
  </div>)}
  {!rows.length&&<p className="am-note">No Finance login is named yet, so nobody can export a bank file.</p>}
  <div className="am-actions"><button type="button" onClick={()=>setRows(list=>[...list,{scope:scopes[0].value,login:''}])}>Add a Finance login</button><button type="button" className="cr-run" disabled={busy} onClick={()=>void save()}>{busy?'Saving…':'Save Finance logins'}</button></div>
  {done&&<p className="am-notice" role="status">{done}</p>}
  {error&&<p className="cr-error" role="alert">{error}</p>}
 </div>;
}

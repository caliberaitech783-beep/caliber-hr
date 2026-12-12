// Salary Processing, payroll steps 5 to 8 (owner, 28 Nov 2026): Masters, after Leave Master. Step 1 the locations the
// login handles salary for; under it, for the opened location and month: the salary sheet (HPC sheet, Non-HPC sheet and
// the combined report, as his prototype), the salary master with its Excel import, other income and deductions, and the
// PF and TDS reports. Office HR saves the calculation (SC-0001 …) once the Final Attendance Roster is locked; it then goes
// to RHR's review and the Director's approval (payroll steps 4, 9, 10: the Review and approval tab, src/salary-approval.jsx),
// and then to the hold salary ledger and Finance's two bank files (steps 11, 12, 13: src/salary-bank.jsx).
// Salary scheme (owner, 1 Dec 2026): after the location, Office HR chooses HPC, Non-HPC (Fixed) or Scheme not set. Every
// tab then shows only that scheme's people, and HPC and Non-HPC are each saved, reviewed, approved and paid on their own.
// Scheme not set lists the people with no scheme, to give them one. PF and TDS stay one report for the location.
// Rule: shared/salary-calc.mjs; routes: server/routes/salary.mjs.
import {idLabel} from '../shared/trial-id.mjs';
import React,{useEffect,useMemo,useRef,useState} from 'react';
import {pulseFetch,readXlsxFile} from '../../bridge';
import {SCHEMES,SCHEME_LABEL,fixedScheme,RUN_SCHEME_LABEL,SKILLS,PT_STATES,MESS_UNITS,PAY,HPC_RATES,ORIGIN_LABEL,salaryHeads,readMasterSheet,readBankSheet,checkMasterLine,quickMasterLine,pickChanges,sitePtState,REMARK_MIN} from '../shared/salary-calc.mjs';
import {REGION_DATA} from '../shared/region-scope.mjs';
import {monthLabel,OT_PAID} from '../shared/final-roster.mjs';
import {OFFICE_MAY_SAVE} from '../shared/salary-approval.mjs';
import SalaryApproval from './salary-approval.jsx';
import SalaryRerun from './salary-rerun.jsx';
import {BankFile,HoldLedger} from './salary-bank.jsx';
import TableSmartPrint from './table-smart-print.jsx';
import MasterImportPreview from './master-import-preview.jsx';
import {defaultImportSelection,selectedImportRecords,UPDATE_IMPORT_LABELS} from './master-import-preview.mjs';
import {MASTER_GROUPS,MASTER_STATES,masterTiles,masterGroups,masterGroupTotal,filterMaster} from '../shared/salary-master-drill.mjs';
import {loadSalarySheet} from './salary-sheet-source.mjs';
import './caliber-recheck.css';
import './attendance-masters.css';
import './final-roster.css';

// Paise only when an amount has some (the mess to the paisa: ₹102.50 stays ₹102.50).
const inr=value=>{if(value===''||value===null||value===undefined)return '';const v=Math.round((Number(value)||0)*100)/100;return '₹'+(Number.isInteger(v)?v.toLocaleString('en-IN'):v.toLocaleString('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2}));};
const shortDate=date=>date?String(date).slice(8,10)+'-'+String(date).slice(5,7)+'-'+String(date).slice(0,4):'';
const stamp=value=>value?new Date(value).toLocaleString('en-IN',{timeZone:'Asia/Kolkata',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',hour12:false}):'';
const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const roleText=role=>(role.administrator?'MIS administrator':role.officeHr?'Office HR (prepares)':role.rhr?'RHR (reviews)':role.director?'Director (approves)':'')+(role.finance?(role.view?' · ':'')+'Finance (bank file)':'');
const money=(key,label)=>({key,label,value:r=>r[key]??'',render:r=>r[key]===''||r[key]===undefined?'':inr(r[key])});
// A person on the site's Mess exemption list (owner, 4 Dec 2026) pays no mess: the sheet says why the mess is nil.
const MESS={...money('mess','Food (mess)'),render:r=>r.mess===''||r.mess===undefined?'':r.messExempt?<span>{inr(r.mess)}<span className="cr-sub">Mess exemption list</span></span>:inr(r.mess)};
const DEDUCTIONS=[money('epf','EPF'),money('esic','ESIC'),money('pt','Professional Tax'),MESS,money('tds','TDS (new regime)'),money('salaryAdvance','Salary advance'),money('loanAdvance','Loan advance'),money('otherDeduction','Other deduction')];
const IDENTITY=[{key:'employeeId',label:'Emp. ID',value:r=>r.employeeId||''},{key:'aadhaar',label:'Aadhaar no.',value:r=>r.aadhaar||''},{key:'uan',label:'UAN no.',value:r=>r.uan||''},{key:'name',label:'Name',value:r=>r.name||''},{key:'designation',label:'Designation',value:r=>r.designation||''}];
const BANK=[{key:'ifsc',label:'IFSC code',value:r=>r.ifsc||''},{key:'accountNo',label:'Account no.',value:r=>r.accountNo||''},{key:'bankName',label:'Bank name',value:r=>r.bankName||''}];
const TABS=[['sheet','Salary sheet'],['employee','Employee salary'],['review','Review and approval'],['ledger','Hold salary ledger'],['bank','Bank file'],['released','Released hold salaries'],['master','Salary master'],['adjust','Other income and deductions'],['pf','PF report'],['tds','TDS report']];
// "Finance Dept receives bank sheet only" (payroll step 4): a login that is only Finance at the location gets the two bank file tabs.
const FINANCE_TABS=['bank','released'];
// Scheme not set: only the salary master, to give each person a scheme. Nothing is calculated for them.
const tabsFor=(role,scheme)=>!role.view?TABS.filter(([key])=>FINANCE_TABS.includes(key)):scheme==='NONE'?TABS.filter(([key])=>key==='master'):TABS;
const totalRow=(lines,totals,label)=>lines.length?[{total:true,name:label,...totals,deductions:totals.deductions}]:[];
// The scheme choice: HPC and Non-HPC; Scheme not set for those who prepare or review; and the calculation saved before the
// split by scheme, only for a month that has one.
const SCHEME_CHOICES=[['HPC','HPC','Wage rate × payable days'],['FIX','Non-HPC (Fixed)','Fixed salary ÷ month days × payable days'],['SITE','Site Staff','Fixed salary ÷ month days × payable days, no PH'],['NONE','Scheme not set','Choose HPC, Non-HPC or Site Staff for each person'],
 ['ALL','HPC + Non-HPC','Saved before the split by scheme']];
const schemeName=scheme=>scheme==='NONE'?'Scheme not set':RUN_SCHEME_LABEL[scheme]||'';
// The people of one scheme in the salary master list (ALL: everybody).
const ofScheme=(people,scheme)=>scheme==='ALL'?people:people.filter(p=>p.scheme===scheme);

export default function SalaryProcessing({session,ReportSection}){
 const headers=useMemo(()=>({Authorization:`Bearer ${session.token}`,'Content-Type':'application/json'}),[session.token]);
 const [month,setMonth]=useState(()=>today().slice(0,7));
 const [data,setData]=useState(null),[site,setSite]=useState(''),[tab,setTab]=useState('sheet'),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(''),[stampKey,setStampKey]=useState(0);
 const run=useRef(0);
 const ask=async(url,options)=>{
  const response=await pulseFetch(url,{headers,...options}),answer=await response.json().catch(()=>({}));
  if(!response.ok)throw Object.assign(new Error(answer.error||'Salary Processing is unavailable.'),{problems:answer.problems||null});
  return answer;
 };
 const load=async()=>{
  const mine=++run.current;setBusy(true);setError('');
  try{const answer=await ask('/api/salary?month='+month);if(run.current===mine)setData(answer);}
  catch(e){if(run.current===mine)setError(e.message);}
  finally{if(run.current===mine)setBusy(false);}
 };
 useEffect(()=>{void load();return()=>{run.current++;};},[month]);
 const [scheme,setScheme]=useState('HPC'),[people,setPeople]=useState(null);
 const changed=message=>{setNotice(message||'');setStampKey(key=>key+1);void load();};
 const sites=data?.sites||[],opened=sites.find(s=>s.site===site),runs=data?.runs||[];
 useEffect(()=>{
  if(!site||typeof BroadcastChannel==='undefined')return;
  const channel=new BroadcastChannel('salary-adjustments-changed');
  channel.onmessage=({data})=>{
   if(data?.site===site&&data.month===month)setStampKey(key=>key+1);
  };
  return()=>channel.close();
 },[site,month]);
 // The salary master of the opened location, read once: it says each person's scheme (for the counts and the lists).
 useEffect(()=>{
  setPeople(null);
  if(!opened?.role.view)return;
  let live=true;
  ask('/api/salary/master?site='+encodeURIComponent(opened.site)).then(a=>{if(live)setPeople(a);}).catch(e=>{if(live)setError(e.message);});
  return()=>{live=false};
 },[site,stampKey,Boolean(opened?.role.view)]);
 // Each scheme's readiness for the month (owner, 1 Dec 2026): ready to process, blocked and why, or saved.
 const [ready,setReady]=useState(null);
 // Re-run salary for the month with one OTP (owner, 5 Dec 2026): the panel above Step 1 (src/salary-rerun.jsx).
 const [rerunOpen,setRerunOpen]=useState(false);
 useEffect(()=>{
  setReady(null);
  if(!opened?.role.view)return;
  let live=true;
  ask(`/api/salary/readiness?site=${encodeURIComponent(opened.site)}&month=${month}`).then(a=>{if(live)setReady(a);}).catch(()=>{});
  return()=>{live=false};
 },[site,month,stampKey,Boolean(opened?.role.view)]);
 const choices=opened?SCHEME_CHOICES.filter(([key])=>key==='ALL'?Boolean(opened.runs?.ALL):key==='NONE'?opened.role.view:true):[];
 const chosen=choices.some(([key])=>key===scheme)?scheme:'HPC';
 const tabs=opened?tabsFor(opened.role,chosen):[],shown=tabs.some(([key])=>key===tab)?tab:tabs[0]?.[0]||'';
 const runCell=key=>({key:'run'+key,label:RUN_SCHEME_LABEL[key],value:r=>r.runs?.[key]?`${r.runs[key].calcNo} · ${r.runs[key].stage}`:'Not saved',
  render:r=>r.runs?.[key]?<span className={'fr-state '+(r.runs[key].status==='approved'?'fr-locked':'fr-open')}>{r.runs[key].calcNo} · {r.runs[key].stage}</span>:'Not saved'});
 const savedRuns=r=>Object.values(r.runs||{});
 const siteColumns=[{key:'site',label:'Location',value:r=>r.site},{key:'role',label:'Your role',value:r=>roleText(r.role)},
  {key:'roster',label:'Final Attendance Roster',value:r=>r.rosterLocked?'Locked for salary':'Not locked',render:r=><span className={'fr-state '+(r.rosterLocked?'fr-locked':'fr-open')}>{r.rosterLocked?'Locked for salary':'Not locked'}</span>},
  runCell('HPC'),runCell('FIX'),runCell('SITE'),...(sites.some(s=>s.runs?.ALL)?[runCell('ALL')]:[]),
  {key:'employees',label:'Emp.',value:r=>savedRuns(r).length?savedRuns(r).reduce((t,run)=>t+(run.totals.employees||0),0):''},
  {key:'toPay',label:'To pay',value:r=>savedRuns(r).length?savedRuns(r).reduce((t,run)=>t+(run.totals.toPay||0),0):'',render:r=>savedRuns(r).length&&r.role.view?inr(savedRuns(r).reduce((t,run)=>t+(run.totals.toPay||0),0)):''}];
 const runColumns=[{key:'calcNo',label:'Calc no.',value:r=>r.calcNo},{key:'site',label:'Location',value:r=>r.site},{key:'month',label:'Month',value:r=>r.monthLabel},{key:'scheme',label:'Scheme',value:r=>r.schemeLabel||''},{key:'stage',label:'Approval',value:r=>r.stage||''},{key:'schemes',label:'Employees by scheme',value:r=>r.schemes},
  {key:'employees',label:'Emp.',value:r=>r.totals.employees},{key:'gross',label:'Gross salary',value:r=>r.totals.gross,render:r=>inr(r.totals.gross)},{key:'deductions',label:'Total deduction',value:r=>r.totals.deductions,render:r=>inr(r.totals.deductions)},
  {key:'net',label:'Net payment',value:r=>r.totals.net,render:r=>inr(r.totals.net)},{key:'exGratia',label:'Ex-gratia',value:r=>r.totals.exGratia,render:r=>inr(r.totals.exGratia)},
  {key:'toPay',label:'To pay',value:r=>r.totals.toPay,render:r=>inr(r.totals.toPay)},{key:'savedAt',label:'Saved on',value:r=>stamp(r.savedAt)},{key:'savedBy',label:'Saved by',value:r=>r.savedBy}];

 return <section className="caliber-recheck attendance-masters final-roster salary-processing">
  <header className="cr-head">
   <div><h1>Salary Processing</h1>
    <p>Salary is worked out from the Final Attendance Roster: wage rate or fixed salary on the payable days, then other income, EPF, Professional Tax, mess, TDS and the deductions entered, and ex-gratia for {OT_PAID?'OT days and ':''}public holidays worked.{OT_PAID?'':' OT is not calculated for now.'}
     It is a preview while the roster is live and is saved (SC number) only once the roster is locked for salary. The saved sheet goes to RHR for review and to the Director for approval; Finance then exports the bank file, and a held salary is paid after its release from the hold salary ledger. Financial year {data?.financialYear||''}.</p></div>
   <div className="am-head-tools">
    <label>Payroll month<input type="month" value={month} min="2026-11" onChange={e=>{if(e.target.value){setMonth(e.target.value);setNotice('');}}}/></label>
    {sites.some(s=>s.role.view)&&<button type="button" aria-expanded={rerunOpen} onClick={()=>setRerunOpen(!rerunOpen)}>{rerunOpen?'Close the re-run':'Re-run salary for the month'}</button>}
    <button type="button" disabled={busy} onClick={()=>changed('')}>{busy?'Reading…':'Refresh'}</button>
   </div>
  </header>
  {error&&<p className="cr-error" role="alert">{error}</p>}
  {notice&&<p className="am-notice" role="status">{notice}</p>}
  {rerunOpen&&sites.some(s=>s.role.view)&&<SalaryRerun key={'rerun'+month} ask={ask} month={month} ReportSection={ReportSection} onChanged={changed} onClose={()=>setRerunOpen(false)}/>}
  <ReportSection key="sp-sites" reportKey="Salary Processing locations" title={`Step 1 · Locations · ${monthLabel(month)}`} category="salary-locations" dataReady={!busy} recordDateFilter={false}
   description="The locations you handle salary for: whether the attendance roster is locked, whether Office HR has saved the calculation, and who has the sheet now. Press a location to open it."
   rows={sites} columns={siteColumns} rowKey={r=>r.siteKey} rowClassName={r=>r.site===site?'report-row-picked':''} onRowClick={r=>{setSite(r.site);setNotice('');if(!r.role.view)setTab('bank');else if(!r.role.prepare&&(r.role.rhr||r.role.director))setTab('review');}}
   emptyMessage={busy?'Reading…':'No location is given to your login for salary. Salary is handled by the Office HR, RHR and Directors named on Masters › Attendance Approval (Trip Cards), by the Finance logins an MIS administrator names here, and by MIS administrators.'}/>
  {opened&&<>
   <div className="sp-schemes" role="radiogroup" aria-label="Salary scheme">
    <span className="sp-schemes-label">Salary scheme</span>
    {choices.map(([key,label,how])=>{const count=people?.schemes?.[key],run=opened.runs?.[key],status=ready?.schemes?.[key];
     // Scheme not set is never processed: marked red while anybody is in it.
     const tone=key==='NONE'?(count>0?'sp-excluded':'sp-ok'):status?'sp-'+status.state:'';
     const line=key==='NONE'?(count>0?`Not processed${ready?.noScheme?.withDays?` · ${ready.noScheme.withDays} with payable days`:''}`:'Everybody has a scheme')
      :status?status.reason:run?`${run.calcNo} · ${run.stage}`:how;
     return <button type="button" key={key} role="radio" aria-checked={chosen===key} className={'sp-scheme '+tone+(chosen===key?' sp-scheme-on':'')}
      onClick={()=>{setScheme(key);setNotice('');if(status?.state==='ready')setTab('sheet');}}>
      <strong>{status?.state==='ready'?'✓ ':key==='NONE'&&count>0||status?.state==='blocked'?'⚠ ':''}{label}{count!==undefined&&key!=='ALL'?` · ${count}`:''}</strong><span className="sp-scheme-state">{line}</span>
     </button>;})}
   </div>
   {chosen==='NONE'&&people?.schemes?.NONE>0&&<p className="sp-excluded-note" role="status"><strong>Salary is not processed for these {people.schemes.NONE.toLocaleString('en-IN')} {people.schemes.NONE===1?'person':'people'}</strong>{ready?.noScheme?.withDays?` (${ready.noScheme.withDays} of them have payable days in ${monthLabel(month)})`:''}. They are in neither the HPC nor the Non-HPC calculation until they get a scheme: choose HPC or Non-HPC (Fixed) on each line below and save.</p>}
   {(chosen==='HPC'||chosen==='FIX'||chosen==='SITE')&&ready?.schemes?.[chosen]&&<p className={ready.schemes[chosen].state==='ready'?'am-notice':'am-note'} role="status">
    <strong>{RUN_SCHEME_LABEL[chosen]}:</strong> {ready.schemes[chosen].reason}.{ready.schemes[chosen].state==='ready'?' Open Salary sheet and save the calculation to process it.':''}{ready.schemes[chosen].noBank?` ${ready.schemes[chosen].noBank} without bank details: they are held by the system at the Director's approval until the account is entered.`:''}</p>}
   {chosen!=='NONE'&&chosen!=='ALL'&&opened.role.view&&people?.schemes?.NONE>0&&<p className="cr-refused">{people.schemes.NONE} {people.schemes.NONE===1?'person of':'people of'} {opened.site} {people.schemes.NONE===1?'has':'have'} no salary scheme yet and {people.schemes.NONE===1?'is':'are'} in neither calculation. Give them a scheme under "Scheme not set".</p>}
   {chosen==='ALL'&&<p className="am-note">{opened.runs.ALL.calcNo} was saved before salary was split by scheme: it holds both schemes for {monthLabel(month)} and is reviewed, approved and paid as it is. To save HPC and Non-HPC separately instead, delete it while it is with Office HR (Employee salary).</p>}
   <div className="am-actions" role="tablist" aria-label="Salary sections">{tabs.map(([key,label])=><button type="button" key={key} role="tab" aria-selected={shown===key} className={shown===key?'cr-run':''} onClick={()=>{setTab(key);setNotice('');}}>{label}</button>)}</div>
   {shown==='sheet'&&<Sheet key={'sheet'+site+month+chosen+stampKey} ask={ask} site={opened} month={month} scheme={chosen} ReportSection={ReportSection} onChanged={changed}/>}
   {shown==='employee'&&<EmployeeSalary key={'employee'+site+month+chosen+stampKey} ask={ask} site={opened} month={month} scheme={chosen} onChanged={changed}/>}
   {shown==='review'&&<SalaryApproval key={'review'+site+month+chosen+stampKey} ask={ask} site={opened} month={month} scheme={chosen} ReportSection={ReportSection} onChanged={changed} said={notice}/>}
   {shown==='ledger'&&<HoldLedger key={'ledger'+site+month+chosen+stampKey} ask={ask} site={opened} month={month} scheme={chosen} ReportSection={ReportSection} onChanged={changed} said={notice}/>}
   {shown==='bank'&&<BankFile key={'bank'+site+month+chosen+stampKey} ask={ask} site={opened} month={month} scheme={chosen} kind="main" ReportSection={ReportSection} onChanged={changed}/>}
   {shown==='released'&&<BankFile key={'released'+site+month+chosen+stampKey} ask={ask} site={opened} month={month} scheme={chosen} kind="release" ReportSection={ReportSection} onChanged={changed}/>}
   {shown==='master'&&<Master key={'master'+site+chosen+stampKey} ask={ask} site={opened} scheme={chosen} data={people} ReportSection={ReportSection} onChanged={changed}/>}
   {shown==='adjust'&&<Adjustments key={'adjust'+site+month+chosen+stampKey} ask={ask} site={opened} month={month} scheme={chosen} people={people?.people||null} ReportSection={ReportSection} onChanged={changed}/>}
   {(shown==='pf'||shown==='tds')&&<Statutory key={shown+site+month+stampKey} ask={ask} site={opened} month={month} which={shown} ReportSection={ReportSection}/>}
  </>}
  {(!sites.length||sites.some(s=>s.role.view))&&<ReportSection key="sp-runs" reportKey="Saved salary calculations" title="Saved salary calculations" category="salary-runs" dataReady={!busy} recordDateFilter={false}
   description="Every calculation Office HR has saved at your locations, newest first, and who has it now."
   rows={runs} columns={runColumns} rowKey={r=>r.calcNo} emptyMessage="No salary calculation is saved yet."/>}
 </section>;
}

// One employee's salary head by head, as the ERP salary screen the owner showed on 30 Nov 2026: Calculate (this employee
// now), Prepare for all (save the whole location's calculation) and Delete salary for given month. Heads: salaryHeads.
// Arrears, as the ERP salary screen: Arrear date, Arrear from / to month, Prepare Arrear, Delete Arrear for Given Month.
// The arrear (revised salary less what each earlier month paid, same days) is paid with this month's salary.
const monthBefore=month=>{const [y,m]=month.split('-').map(Number);return m===1?`${y-1}-12`:`${y}-${String(m-1).padStart(2,'0')}`;};
function Arrears({ask,site,month,number,onChanged}){
 const [data,setData]=useState(null),[from,setFrom]=useState('2026-11'),[to,setTo]=useState(()=>monthBefore(month)),[date,setDate]=useState(today()),[reason,setReason]=useState(''),[confirm,setConfirm]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
 useEffect(()=>{let live=true;ask(`/api/salary/arrears?site=${encodeURIComponent(site.site)}&month=${month}`).then(a=>{if(live)setData(a);}).catch(e=>{if(live)setError(e.message);});return()=>{live=false};},[]);
 const arrear=data?.arrear||null,mine=arrear&&number?arrear.lines.find(l=>String(l.number)===String(number)):null;
 const send=async(body,message)=>{setBusy(true);setError('');try{const r=await ask('/api/salary/arrears',{method:'POST',body:JSON.stringify({site:site.site,month,...body})});onChanged(message(r));}catch(e){setError(e.message);}finally{setBusy(false);}};
 const firstMonth=month<='2026-11';
 return <div className="am-form">
  <h2>Arrear · paid with {monthLabel(month)}</h2>
  {arrear?<p className="am-note">{arrear.arNo}: {monthLabel(arrear.from)}{arrear.from===arrear.to?'':' to '+monthLabel(arrear.to)}, arrear date {shortDate(arrear.arrearDate)}, {arrear.totals.employees} employees, {inr(arrear.totals.amount)} (EPF {inr(arrear.totals.epf)}) · {arrear.savedBy} · {stamp(arrear.savedAt)}</p>
   :<p className="am-note">{firstMonth?'November 2026 is the first salary month, so it has no earlier month to revise.':'No arrear is prepared for this month. After a salary is revised in the salary master, prepare the arrear of the months already saved.'}</p>}
  {site.role.prepare&&!firstMonth&&<div className="am-grid">
   <label>Arrear date<input type="date" value={date} onChange={e=>setDate(e.target.value)}/></label>
   <label>Arrear from month<input type="month" min="2026-11" max={monthBefore(month)} value={from} onChange={e=>setFrom(e.target.value)}/></label>
   <label>Arrear to month<input type="month" min="2026-11" max={monthBefore(month)} value={to} onChange={e=>setTo(e.target.value)}/></label>
  </div>}
  {site.role.prepare&&!firstMonth&&<div className="am-actions">
   <button type="button" className="cr-run" disabled={busy||!from||!to||from>to} onClick={()=>void send({from,to,arrearDate:date},r=>`${r.arNo} prepared: ${r.totals.employees} employees, ${inr(r.totals.amount)} paid with ${monthLabel(month)}.${r.replaced?` It replaces ${r.replaced}.`:''}`)}>{busy?'Working…':arrear?'Prepare arrear again':'Prepare arrear'}</button>
   <button type="button" disabled={busy||!arrear} onClick={()=>setConfirm(true)}>Delete arrear for given month</button>
  </div>}
  {confirm&&<div role="dialog" aria-label="Delete arrear for given month"><p>Delete {arrear?.arNo}? The arrear is no longer paid with {monthLabel(month)}; it is kept for audit.</p>
   <label>Why<input value={reason} maxLength={300} onChange={e=>setReason(e.target.value)} placeholder="At least 10 letters"/></label>
   <div className="am-actions"><button type="button" disabled={busy||reason.trim().length<10} onClick={()=>void send({action:'delete',reason},r=>`${r.arNo} deleted.`)}>Delete arrear</button><button type="button" onClick={()=>setConfirm(false)}>Cancel</button></div></div>}
  {error&&<p className="cr-error" role="alert">{error}</p>}
  {mine&&<TableSmartPrint row title={`Salary processing · Arrear by month · ${arrear?.arNo||''} · ${monthLabel(month)}`}/>}
  {mine&&<div className="cr-record-table sp-rules"><table aria-label="Arrear by month">
   <thead><tr><th>Month</th><th style={{textAlign:'right'}}>Paid days</th><th style={{textAlign:'right'}}>Salary then</th><th style={{textAlign:'right'}}>Revised salary</th><th style={{textAlign:'right'}}>Paid</th><th style={{textAlign:'right'}}>Revised</th><th style={{textAlign:'right'}}>Rev. diff (arrear)</th><th style={{textAlign:'right'}}>EPF arrear</th></tr></thead>
   <tbody>{mine.months.map(m=><tr key={m.month}><td>{monthLabel(m.month)}</td><td style={{textAlign:'right'}}>{m.payableDays}</td><td style={{textAlign:'right'}}>{inr(m.paidSalary)}</td><td style={{textAlign:'right'}}>{inr(m.revisedSalary)}</td><td style={{textAlign:'right'}}>{inr(m.earnedThen)}</td><td style={{textAlign:'right'}}>{inr(m.earnedNow)}</td><td style={{textAlign:'right'}}>{inr(m.amount)}</td><td style={{textAlign:'right'}}>{inr(m.epf)}</td></tr>)}
    <tr className="tt-total"><td>Arrear amount</td><td/><td/><td/><td/><td/><td style={{textAlign:'right'}}>{inr(mine.amount)}</td><td style={{textAlign:'right'}}>{inr(mine.epf)}</td></tr></tbody>
  </table></div>}
 </div>;
}

function EmployeeSalary({ask,site,month,scheme,onChanged}){
 const [sheet,setSheet]=useState(null),[pick,setPick]=useState(''),[query,setQuery]=useState(''),[payDate,setPayDate]=useState(today()),[reason,setReason]=useState(''),[confirm,setConfirm]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const label=schemeName(scheme);
 const calculate=async()=>{setBusy(true);setError('');try{setSheet(await loadSalarySheet(ask,`/api/salary/calculate?site=${encodeURIComponent(site.site)}&month=${month}&scheme=${scheme}`));}catch(e){setError(e.message);}finally{setBusy(false);}};
 useEffect(()=>{void calculate();},[]);
 if(error&&!sheet)return <p className="cr-error" role="alert">{error}</p>;
 if(!sheet)return <p className="cr-progress" role="status">Working out the salary of {site.site}…</p>;
 const everyone=[...sheet.lines.map(l=>({...l,ok:true})),...sheet.problems.map(p=>({...p,ok:false}))];
 const q=query.trim().toLowerCase(),found=q?everyone.filter(p=>`${p.employeeId} ${p.name} ${p.designation}`.toLowerCase().includes(q)).slice(0,12):[];
 const line=everyone.find(p=>p.number===pick)||null,range=monthLabel(month);
 const days=new Date(Date.UTC(+month.slice(0,4),+month.slice(5,7),0)).getUTCDate();
 const prepare=async()=>{setBusy(true);setError('');
  try{const saved=await ask('/api/salary/save',{method:'POST',body:JSON.stringify({site:site.site,month,scheme,payDate})});onChanged(`${saved.calcNo} prepared for all ${saved.totals.employees} ${label} employees of ${site.site}, ${range}: to pay ${inr(saved.totals.toPay)}.${saved.replaced?` It replaces ${saved.replaced}.`:''}`);}
  catch(e){setError(e.message);}finally{setBusy(false);}};
 const remove=async()=>{setBusy(true);setError('');
  try{const gone=await ask('/api/salary/delete',{method:'POST',body:JSON.stringify({site:site.site,month,scheme,reason})});onChanged(`${gone.calcNo} deleted: the ${label} salary of ${site.site} for ${range} is no longer saved.`);}
  catch(e){setError(e.message);}finally{setBusy(false);}};
 const fmt=h=>h.kind==='days'?Number(h.value).toFixed(2):Number(h.value).toLocaleString('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2});
 const slipNo=sheet.saved&&line?.ok?`${sheet.saved.calcNo}/${String(sheet.lines.findIndex(l=>l.number===line.number)+1).padStart(4,'0')}`:'';
 return <>
  <div className="am-form">
   <h2>Employee salary · {label} · {site.site}</h2>
   <div className="am-grid">
    <label>Location<input readOnly value={site.site}/></label>
    <label>For month<input readOnly value={`01 to ${days} ${range}`}/></label>
    <label>Total days<input readOnly value={days}/></label>
    <label>Employee<input type="search" placeholder="Employee ID or name" value={query} onChange={e=>setQuery(e.target.value)} aria-label="Find the employee"/></label>
    <label>Salary scheme<input readOnly value={line?.ok?line.schemeLabel:''}/></label>
    <label>Salary no.<input readOnly value={slipNo||(sheet.saved?'':'Not prepared yet')}/></label>
   </div>
   {found.length>0&&<ul className="cr-refused" role="listbox" aria-label="Employees found">{found.map(p=><li key={p.number}><button type="button" onClick={()=>{setPick(p.number);setQuery(`${p.employeeId} ${p.name}`);}}>{p.employeeId} · {p.name} · {p.designation}{p.ok?'':' · not on the salary master'}</button></li>)}</ul>}
   <div className="am-actions">
    <button type="button" className="cr-run" disabled={busy} onClick={()=>void calculate()}>{busy?'Working…':'Calculate'}</button>
    {site.role.prepare&&<><label>Salary date <input type="date" value={payDate} onChange={e=>setPayDate(e.target.value)}/></label>
     <button type="button" disabled={busy||scheme==='ALL'||Boolean(sheet.combined)||!sheet.locked||sheet.problems.length>0||!sheet.lines.length} onClick={()=>void prepare()}>Prepare for all</button>
     <button type="button" disabled={busy||!sheet.saved} onClick={()=>setConfirm(true)}>Delete salary for given month</button></>}
   </div>
   {site.role.prepare&&scheme==='ALL'&&<p className="am-note">A calculation of both schemes is not saved any more: delete {sheet.saved?.calcNo||'it'} and prepare HPC and Non-HPC (Fixed) separately.</p>}
   {site.role.prepare&&sheet.combined&&<p className="am-note">{sheet.combined.calcNo} holds both schemes for {range} (saved before the split by scheme). Delete it under "HPC + Non-HPC" first.</p>}
   {site.role.prepare&&!sheet.locked&&<p className="am-note">Prepare for all opens once the Final Attendance Roster of {range} is locked for salary.</p>}
   {site.role.prepare&&sheet.locked&&sheet.problems.length>0&&<p className="am-note">Prepare for all waits for {sheet.problems.length} {label} {sheet.problems.length===1?'person':'people'} with no usable salary master line.</p>}
   {confirm&&<div className="am-form" role="dialog" aria-label="Delete salary for given month">
    <p>Delete {sheet.saved?.calcNo}, the {label} salary of {site.site} for {range}? It is kept for audit but nothing is paid from it, and the month can be prepared again. The other scheme's calculation is not touched.</p>
    <label>Why<input value={reason} maxLength={300} onChange={e=>setReason(e.target.value)} placeholder="At least 10 letters"/></label>
    <div className="am-actions"><button type="button" disabled={busy||reason.trim().length<10} onClick={()=>void remove()}>Delete salary</button><button type="button" onClick={()=>setConfirm(false)}>Cancel</button></div>
   </div>}
   {error&&<p className="cr-error" role="alert">{error}</p>}
  </div>
  <Arrears ask={ask} site={site} month={month} number={line?.number||''} onChanged={onChanged}/>
  {line&&!line.ok&&<p className="cr-refused">{line.employeeId} {line.name}: {line.problem}</p>}
  {line?.ok&&<TableSmartPrint row title={`Salary processing · ${line.employeeId} ${line.name} · ${monthLabel(month)}`}/>}
  {line?.ok&&<div className="cr-record-table sp-rules"><table aria-label={`Salary of ${line.name}`}>
   <thead><tr><th>SN</th><th>Salary head</th><th style={{textAlign:'right'}}>Value for current month</th><th style={{textAlign:'right'}}>Net value</th><th>How</th></tr></thead>
   <tbody>{salaryHeads(line).map(h=><tr key={h.sn} className={['GROSS EARNING','NET PAY','TO PAY'].includes(h.head)?'tt-total':''}><td>{h.sn}</td><td>{h.head}</td><td style={{textAlign:'right'}}>{fmt(h)}</td><td style={{textAlign:'right'}}>{fmt(h)}</td><td className="cr-sub">{h.note}</td></tr>)}</tbody>
  </table></div>}
  {!line&&<p className="am-note">Find an employee by ID or name to see the salary head by head. {sheet.lines.length} {label} employees on the sheet{sheet.problems.length?`, ${sheet.problems.length} not on the salary master`:''}.</p>}
 </>;
}

// The salary sheet of the opened location and scheme, and its save. HPC and Non-HPC each have their own sheet; a month
// saved before the split by scheme (ALL) keeps the HPC sheet, Non-HPC sheet and combined report of that calculation.
function Sheet({ask,site,month,scheme,ReportSection,onChanged}){
 const [sheet,setSheet]=useState(null),[pick,setView]=useState('HPC'),[payDate,setPayDate]=useState(today()),[busy,setBusy]=useState(false),[error,setError]=useState('');
 useEffect(()=>{let live=true;loadSalarySheet(ask,`/api/salary/calculate?site=${encodeURIComponent(site.site)}&month=${month}&scheme=${scheme}`).then(a=>{if(live)setSheet(a);}).catch(e=>{if(live)setError(e.message);});return()=>{live=false};},[]);
 if(error&&!sheet)return <p className="cr-error" role="alert">{error}</p>;
 if(!sheet)return <p className="cr-progress" role="status">Working out the {schemeName(scheme)} salary of {site.site}…</p>;
 const view=scheme==='ALL'?pick:scheme,label=schemeName(scheme);
 const lines=view==='BOTH'?sheet.lines:sheet.lines.filter(l=>l.scheme===view);
 const sum=key=>lines.reduce((total,l)=>total+(Number(l[key])||0),0);
 const totals=Object.fromEntries(['earning','basic','otherAllowance','earnedOtherIncome','otherIncome','arrear','gross','epf','esic','pt','mess','tds','salaryAdvance','loanAdvance','otherDeduction','deductions','net','exGratia','toPay','fixedSalary'].map(k=>[k,sum(k)]));
 // Owner, 4 Dec 2026: the PH days are shown inside the working (payable) days; a PH worked is also a day apart, paid as ex-gratia.
 // A person on the site's No-PH list (owner, 4 Dec 2026) has no PH in the working days: the sheet says so, and how many were not paid.
 // Final PH rule (owner, 5 Dec 2026; shared/final-roster.mjs dayTotals), the same columns as the Final Attendance Roster:
 // Working days = the payable days less the PH not worked but paid (phDays − phWorkedDays); PH day = every paid PH, worked
 // or not (phDays); Working days + PH day = Total days. The amounts are unchanged: the wage is still paid on the payable
 // days (working days + the PH not worked) and a PH worked once more as ex-gratia, outside gross and PF.
 const phNotWorked=r=>Math.max(0,(Number(r.phDays)||0)-(Number(r.phWorkedDays)||0));
 // From 7 Dec 2026 a PH not worked but paid (PH-P) is out of the payable days and paid as ex-gratia (phPaidDays): such a line's
 // payable days are already its working days. A line saved before (no phPaidDays) still has its PH-P inside them.
 const working=r=>r.phPaidDays!==undefined&&r.phPaidDays!==null?Number(r.payableDays)||0:Math.max(0,Math.round(((Number(r.payableDays)||0)-phNotWorked(r))*100)/100);
 const phIn={key:'phDays',label:'PH day',value:r=>r.total?'':r.phDays??'',render:r=>r.total?'':r.noPh?<span>{r.phDays??0}<span className="cr-sub">No-PH list{r.phNotPaid?` · ${r.phNotPaid} PH not paid`:''}</span></span>:r.phDays??''};
 const days={key:'payableDays',label:view==='SITE'?'Payable days (no PH)':'Working days',value:r=>r.total?'':view==='SITE'?r.payableDays:working(r)},monthDays={key:'monthDays',label:'Month days',value:r=>r.total?'':r.monthDays};
 const tail=[{...money('deductions','Total deductions')},money('net','Net'),...(OT_PAID?[{key:'otDays',label:'OT days',value:r=>r.total?'':r.otDays}]:[]),...(view==='SITE'?[]:[{key:'phWorkedDays',label:'PH worked (ex-gratia days)',value:r=>r.total?'':r.phWorkedDays},{key:'phPaidDays',label:'PH not worked (ex-gratia days)',value:r=>r.total?'':r.phPaidDays??''}]),{key:'totalDays',label:'Total days',value:r=>r.total?'':r.totalDays??r.payableDays},money('exGratia','Ex-gratia'),money('toPay','Total pay'),...BANK];
 const columns=view==='HPC'?[...IDENTITY,monthDays,days,phIn,{key:'perDay',label:'Wage rate',value:r=>r.total?'':r.perDay,render:r=>r.total?'':<span>{inr(r.perDay)}<span className="cr-sub">{r.skill} category</span></span>},money('earning','Wage earning'),money('earnedOtherIncome','Earned other income'),money('otherIncome','Other income'),money('arrear','Arrear'),money('gross','Gross salary'),...DEDUCTIONS,...tail]
  :fixedScheme(view)?[...IDENTITY,monthDays,days,...(view==='SITE'?[{key:'phNotPaid',label:'PH not paid',value:r=>r.total?'':r.phNotPaid??''}]:[phIn]),money('fixedSalary','Fixed monthly salary'),{key:'perDay',label:'Per day salary',value:r=>r.total?'':r.perDay,render:r=>r.total?'':'₹'+Number(r.perDay).toLocaleString('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2})},money('earning','Salary earning'),money('earnedOtherIncome','Earned other income'),money('otherIncome','Other income'),money('arrear','Arrear'),money('gross','Gross salary'),...DEDUCTIONS,...tail]
  :[...IDENTITY,{key:'schemeLabel',label:'Salary type',value:r=>r.schemeLabel||''},{key:'rate',label:'Wage rate',value:r=>r.total?'':r.rate,render:r=>r.total?'':<span>{inr(r.rate)}<span className="cr-sub">{r.skill} category{fixedScheme(r.scheme)?` · per day ${inr(r.perDay)}`:''}</span></span>},
    {key:'basicDays',label:'A – Basic days',value:r=>r.total?'':r.basicDays,render:r=>r.total?'':<span>{r.basicDays}{r.unitDays!==null&&r.unitDays!==undefined?<span className="cr-sub">unit days {r.unitDays}</span>:r.payableDays>PAY.basicDays?<span className="cr-sub">of {r.payableDays} paid</span>:null}</span>},
    money('basic','A – Basic'),money('otherAllowance','B – Other allowance'),money('earnedOtherIncome','Earned other income'),money('otherIncome','Other income'),money('arrear','Arrear'),money('gross','Gross salary'),...DEDUCTIONS,money('deductions','Total deduction'),money('net','Net earning'),money('exGratia','Ex-gratia'),money('toPay','To pay'),...BANK];
 const problemColumns=[{key:'employeeId',label:'Emp. ID',value:r=>r.employeeId},{key:'name',label:'Name',value:r=>r.name},{key:'designation',label:'Designation',value:r=>r.designation},{key:'payableDays',label:'Payable days',value:r=>r.payableDays},{key:'problem',label:'Why the salary cannot be worked out',value:r=>r.problem}];
 const movedOn=sheet.saved&&!OFFICE_MAY_SAVE.includes(sheet.saved.status)?`${sheet.saved.calcNo} is ${String(sheet.saved.stage||'').toLowerCase()}. It has to be sent back to Office HR before the calculation is saved again.`:'';
 const blocked=scheme==='ALL'?'This calculation was saved before the split by scheme and is not saved again. To save HPC and Non-HPC separately, delete it on the Employee salary tab while it is with Office HR.'
  :sheet.combined?`${sheet.combined.calcNo} holds both schemes for ${monthLabel(month)} (saved before the split by scheme). Delete it first under "HPC + Non-HPC", then save ${label}.`
  :movedOn||(!sheet.locked?'The Final Attendance Roster of this location and month is not locked for salary yet. Until then this sheet is a preview.':sheet.problems.length?`Complete the salary master of the ${label} people listed above first.`:!sheet.lines.length?`No ${label} employee has payable days.`:'');
 const save=async()=>{
  setBusy(true);setError('');
  try{const saved=await ask('/api/salary/save',{method:'POST',body:JSON.stringify({site:site.site,month,scheme,payDate})});onChanged(`${saved.calcNo} saved for ${site.site}, ${monthLabel(month)} · ${label}: ${saved.totals.employees} employees, to pay ${inr(saved.totals.toPay)}.${saved.replaced?` It replaces ${saved.replaced}.`:''}`);}
  catch(e){setError(e.message);}finally{setBusy(false);}
 };
 const all=sheet.totals,people=list=>list.slice(0,20).map(p=>`${p.employeeId} ${p.name}`).join(', ')+(list.length>20?` and ${list.length-20} more`:'');
 return <>
  <div className="cr-summary" aria-label="Summary">
   <span><strong>{inr(all.gross)}</strong> gross salary</span><span><strong>{inr(all.deductions)}</strong> total deductions</span><span><strong>{inr(all.net)}</strong> net</span><span><strong>{inr(all.exGratia)}</strong> ex-gratia</span>
   <span><strong>{inr(all.toPay)}</strong> to pay · {all.employees} {scheme==='ALL'?`employees (HPC ${all.hpc} · Non-HPC ${all.fixed})`:`${label} employees`}</span>
   <span className={'fr-state '+(sheet.locked?'fr-locked':'fr-open')}>{sheet.locked?'From the locked roster':'Preview: roster not locked'}</span>
   {sheet.saved&&<span className="fr-state fr-locked">Saved as {sheet.saved.calcNo} · {sheet.saved.savedBy} · {stamp(sheet.saved.savedAt)} · {sheet.saved.stage}</span>}
  </div>
  {sheet.sheetSource==='saved'&&<p className="am-notice" role="status">Showing authoritative saved salary sheet {sheet.sheetVersion}. Every laptop, print and export uses these same saved employees and totals.</p>}
  {sheet.problems.length>0&&<ReportSection key="sp-problems" reportKey="Salary master missing" title={`${scheme==='ALL'?'':label+' · '}People with payable days and no usable salary master (${sheet.problems.length})`} category="salary-problems" recordDateFilter={false}
   description="Complete the missing details for the employees listed below, then open the sheet again." rows={sheet.problems} columns={problemColumns} rowKey={r=>r.number} emptyMessage=""/>}
  {sheet.noScheme?.length>0&&<p className="cr-refused">{sheet.noScheme.length} {sheet.noScheme.length===1?'person has':'people have'} payable days and no salary scheme, so {sheet.noScheme.length===1?'is':'are'} not on this sheet: {people(sheet.noScheme)}. Give them a scheme under "Scheme not set".</p>}
  {sheet.elsewhere?.length>0&&<p className="am-note">{sheet.elsewhere.length} {label} {sheet.elsewhere.length===1?'person is':'people are'} already in the other scheme's calculation of {monthLabel(month)} and {sheet.elsewhere.length===1?'is':'are'} paid there, not here: {sheet.elsewhere.slice(0,20).map(p=>`${p.employeeId} ${p.name} (${p.calcNo})`).join(', ')}.</p>}
  {sheet.noBank>0&&<p className="cr-refused">{sheet.noBank} {sheet.noBank===1?'person has':'people have'} no bank account no. or IFSC in the salary master. The salary can be worked out, but the bank file cannot pay them: at the Director's approval such a salary is put on hold by the system until the account is entered.</p>}
  {/* Owner, 30 Nov 2026: Maharashtra PT has a slab for women (nil up to ₹25,000 a month), read from the gender in Employee Master. */}
  {sheet.hrIncrements?.problem&&<p className="cr-error" role="alert">{sheet.hrIncrements.problem} The salary sheet cannot be saved until HR Pulse answers.</p>}
  {sheet.hrIncrements?.people>0&&<p className="cr-note">{sheet.hrIncrements.people} {sheet.hrIncrements.people===1?'person is':'people are'} paid a salary increment arrear approved in HR Pulse › Salary Increment (Arrear column).</p>}
  {sheet.noGender?.length>0&&<p className="cr-refused">{sheet.noGender.length} {sheet.noGender.length===1?'person':'people'} with Maharashtra Professional Tax {sheet.noGender.length===1?'has':'have'} no gender in Employee Master, so {sheet.noGender.length===1?'is':'are'} taxed on the general slab, not the slab for women: {sheet.noGender.slice(0,20).map(p=>`${p.employeeId} ${p.name}`).join(', ')}{sheet.noGender.length>20?` and ${sheet.noGender.length-20} more`:''}. HR fills in the gender in HR Pulse.</p>}
  {scheme==='ALL'&&<div className="am-actions">{[['HPC','HPC sheet'],['FIX','Non-HPC (fixed) sheet'],['BOTH','Salary report (HPC + Non-HPC)']].map(([key,name])=><button type="button" key={key} className={view===key?'cr-run':''} onClick={()=>setView(key)}>{name}</button>)}</div>}
  <ReportSection key={'sp-sheet-'+view} reportKey={'Salary sheet '+view} title={`Step 2 · ${view==='BOTH'?'Salary report – HPC and Non-HPC':'Salary sheet – '+SCHEME_LABEL[view]} · ${site.site} · ${monthLabel(month)}`} category={'salary-sheet-'+view} recordDateFilter={false}
   description={view==='BOTH'?'A – Basic = wage rate × Basic days (payable days up to 26; unit days for a salary below the HPC rate). B – Other allowance = earning − Basic. EPF = 12% of Basic, ₹3,000 above ₹25,000.'
    :`${view==='HPC'?'Wage earning = wage rate':'Salary earning = fixed salary ÷ month days (exact, not rounded)'} × payable days${view==='SITE'?' (Site Staff: a public holiday is not paid; a PH worked is paid as the day worked, with no ex-gratia)':' (a public holiday not worked is not in the salary: it is paid as ex-gratia)'}. Gross = earning + other income. Net = gross − total deductions. Ex-gratia = ${OT_PAID?'(OT days + PH worked + PH not worked but paid)':'(PH worked + PH not worked but paid)'} × rate${view==='SITE'?' (none for Site Staff)':''}. Total days = working days + PH days. Total pay = net + ex-gratia.`}
   rows={[...lines,...totalRow(lines,totals,`Total · ${lines.length} employees`)]} columns={columns} rowKey={r=>r.total?'total':r.number} rowClassName={r=>r.total?'tt-total':''} isTotalRow={r=>Boolean(r.total)}
   emptyMessage={view==='BOTH'?'Nobody on the sheet.':`No ${SCHEME_LABEL[view]} employee on the sheet.`}/>
  {site.role.prepare&&<div className="am-form">
   <h2>Save the {label} salary calculation</h2>
   <div className="am-grid"><label>Date<input type="date" value={payDate} onChange={e=>setPayDate(e.target.value)}/></label>
    <label> <button type="button" className="cr-run" disabled={busy||Boolean(blocked)} onClick={()=>void save()}>{busy?'Saving…':sheet.saved?'Save again (replaces '+sheet.saved.calcNo+')':`Save ${label} salary calculation`}</button></label></div>
   {blocked?<p className="am-note">{blocked}</p>:<p className="am-note">Check each employee's salary components and bank account on the sheet, then save. Only the {label} employees are saved; the calculation goes to RHR for review and then to the Director for approval (Review and approval), apart from the other scheme.</p>}
   {error&&<p className="cr-error" role="alert">{error}</p>}
  </div>}
 </>;
}

// The salary master of the location's people: the list, the Excel import and one line's edit.
// Designation Salary Rule (owner, 30 Nov 2026): one scheme and category per designation, for every site. The salary
// master builds each person's line from it (or from the person's own HR Pulse joining record) by itself.
const IMPORT_PREVIEW_FIELDS=[['employeeId','Emp. ID'],['name','Name'],['scheme','Scheme'],['skill','Skill'],['fixedSalary','Fixed salary'],['ptState','PT state'],['bankName','Bank'],['ifsc','IFSC']];
const BANK_IMPORT_FIELDS=[['employeeId','Emp. ID'],['name','Employee name'],['bankName','Bank name'],['accountNo','Account no.'],['ifsc','IFSC']];
// data: the location's salary master list, read once by the page; only the chosen scheme's people are listed here
// (Scheme not set: the people with no scheme, to give them one).
function Master({ask,site,scheme,data,ReportSection,onChanged}){
 const [picked,setPicked]=useState(''),[form,setForm]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[problems,setProblems]=useState([]),file=useRef(null),bankFile=useRef(null);
 // Import preview: every Excel line as New / Will update / Problem; only the ticked lines are saved.
 const [importing,setImporting]=useState(null),[importSelected,setImportSelected]=useState(()=>new Set());
 const [bankImporting,setBankImporting]=useState(null),[bankSelected,setBankSelected]=useState(()=>new Set());
 const everyone=data?.people||[],people=ofScheme(everyone,scheme),label=schemeName(scheme);
 const m=key=>r=>r.master?.[key]??'';
 // Dropdowns on every line (owner, 30 Nov 2026): picks[number] holds what Office HR chose; nothing is saved until "Save".
 const [picks,setPicks]=useState({});
 const ptRegion=REGION_DATA.find(r=>r.sites.includes(site.site)),ptDefault=sitePtState(ptRegion?.state,ptRegion?.code);
 const current=(r,key)=>picks[r.number]?.[key]!==undefined?picks[r.number][key]:r.master?.[key]??(key==='ptState'?ptDefault:'');
 const choose=(r,key)=>event=>{const value=event.target.value;setPicks(all=>({...all,[r.number]:{...all[r.number],[key]:value,...(key==='scheme'&&fixedScheme(value)?{skill:''}:{})}}));};
 const edit=site.role.prepare;
 const stop=event=>event.stopPropagation();
 const changed=people.filter(p=>picks[p.number]&&pickChanges(p,picks[p.number]));
 const saveChanged=async()=>{
  const lines=changed.map(p=>quickMasterLine(p,picks[p.number],ptDefault));
  const wrong=lines.map((line,i)=>({line:i+1,employeeId:line.employeeId,problem:checkMasterLine(line).error})).filter(p=>p.problem);
  if(wrong.length){setError(`${wrong.length} line${wrong.length===1?' is':'s are'} not complete. Nothing was saved.`);setProblems(wrong);return;}
  await send(lines,'edit',saved=>{setPicks({});return `Salary master saved for ${site.site}: ${saved.saved} lines (${saved.added} new, ${saved.changed} changed).`;});
 };
 const columns=[{key:'employeeId',label:'Emp. ID',value:r=>r.employeeId},{key:'name',label:'Name',value:r=>r.name,render:r=><span>{r.name}<span className="cr-sub">{r.designation}</span></span>},
  {key:'scheme',label:'Scheme',value:r=>SCHEME_LABEL[current(r,'scheme')]||'',render:r=>edit&&!r.master?.scheme?<select aria-label={`Scheme of ${r.name}`} value={current(r,'scheme')} onClick={stop} onChange={choose(r,'scheme')}><option value="">Choose…</option>{SCHEMES.map(s=><option key={s} value={s}>{SCHEME_LABEL[s]}</option>)}</select>:SCHEME_LABEL[current(r,'scheme')]||''},
  {key:'skill',label:'Skill',value:r=>fixedScheme(current(r,'scheme'))?'':current(r,'skill'),render:r=>fixedScheme(current(r,'scheme'))?'—':edit&&!r.master?.skill?<select aria-label={`Skill category of ${r.name}`} value={current(r,'skill')} onClick={stop} onChange={choose(r,'skill')}><option value="">Choose…</option>{SKILLS.map(s=><option key={s} value={s}>{s} · ₹{HPC_RATES[HPC_RATES.length-1].rates[s]}</option>)}</select>:current(r,'skill')},
  {key:'fixedSalary',label:'Fixed salary',value:r=>current(r,'fixedSalary')||'',render:r=>edit&&!r.master?.fixedSalary&&fixedScheme(current(r,'scheme'))?<input type="number" min={1} step={1} aria-label={`Fixed monthly salary of ${r.name}`} value={current(r,'fixedSalary')||''} onClick={stop} onChange={choose(r,'fixedSalary')} style={{width:'7rem'}}/>:current(r,'scheme')==='FIX'&&current(r,'fixedSalary')?inr(current(r,'fixedSalary')):''},
  {key:'monthlyOtherIncome',label:'Other income / month',value:r=>current(r,'monthlyOtherIncome')||'',render:r=>edit?<input type="number" min={0} step={1} aria-label={`Monthly other income of ${r.name}`} value={current(r,'monthlyOtherIncome')||''} onClick={stop} onChange={choose(r,'monthlyOtherIncome')} style={{width:'7rem'}}/>:current(r,'monthlyOtherIncome')?inr(current(r,'monthlyOtherIncome')):''},
  {key:'ptState',label:'PT state',value:r=>current(r,'ptState'),render:edit?r=><select aria-label={`PT state of ${r.name}`} value={current(r,'ptState')} onClick={stop} onChange={choose(r,'ptState')}>{PT_STATES.map(s=><option key={s}>{s}</option>)}</select>:undefined},
  {key:'mess',label:'Mess',value:r=>!r.master?'':r.master.messUnit==='none'?'None':`₹${r.master.messAmount} per ${r.master.messUnit}`},
  {key:'pf',label:'PF',value:r=>!r.master?'':r.master.pfApplicable?'Yes':'No'},{key:'pan',label:'PAN',value:m('pan')},{key:'uan',label:'UAN',value:m('uan')},{key:'bankName',label:'Bank',value:m('bankName')},
  {key:'accountNo',label:'Account no.',value:m('accountNo')},{key:'ifsc',label:'IFSC',value:m('ifsc')},
  {key:'origin',label:'From',value:r=>r.master?ORIGIN_LABEL[r.master.origin]||'':''},
  {key:'state',label:'Status',value:r=>r.problem||r.bankProblem||'Complete',render:r=><span className={'fr-state '+(r.problem?'fr-open':r.bankProblem?'fr-open':'fr-locked')}>{r.problem?r.problem:r.bankProblem?'No bank details':'Complete'}</span>}];
 const open=row=>{setPicked(row.number);setError('');setProblems([]);const x=row.master||{};
  setForm({employeeId:row.employeeId,scheme:x.scheme||'HPC',skill:x.skill||'',fixedSalary:x.fixedSalary||'',monthlyOtherIncome:x.monthlyOtherIncome||'',ptState:x.ptState||'None',messUnit:x.messUnit||'none',messAmount:x.messAmount||'',pfApplicable:x.pfApplicable===false?'No':'Yes',pan:x.pan||'',uan:x.uan||'',bankName:x.bankName||'',accountNo:x.accountNo||'',ifsc:x.ifsc||'',aadhaar:''});};
 const send=async(lines,source,message)=>{
  setBusy(true);setError('');setProblems([]);
  try{const saved=await ask('/api/salary/master',{method:'POST',body:JSON.stringify({site:site.site,lines,source})});onChanged(message(saved));}
  catch(e){setError(e.message);setProblems(e.problems||[]);}finally{setBusy(false);}
 };
 const importFile=async event=>{
  const chosen=event.target.files?.[0];event.target.value='';if(!chosen)return;
  setBusy(true);setError('');setProblems([]);
  try{
   
   const sheet=readMasterSheet((await readXlsxFile(chosen)).map(row=>row.map(cell=>cell===null||cell===undefined?'':cell)));
   if(!sheet.count){setError('The Excel has no employee line.');return;}
   const here=new Map(everyone.map(p=>[String(p.number),p]));
   const preview=[...sheet.goodLines.map(line=>{const person=here.get(String(line.number)),record={...line,employeeId:idLabel('CMPL',line.number),name:person?.name||''};
     return person?{row:line.line,record,status:person.master?'existing':'new',reason:''}:{row:line.line,record,status:'problem',reason:`Not a person of ${site.site} in Employee Master`};}),
    ...sheet.problems.map(p=>({row:p.line,record:{employeeId:p.employeeId},status:'problem',reason:p.problem}))].sort((a,b)=>a.row-b.row);
   setImporting({name:chosen.name,preview});setImportSelected(defaultImportSelection(preview,{tickExisting:true}));
  }catch(e){setError(e.message||'This file could not be read as an Excel workbook.');}finally{setBusy(false);}
 };
 const importBankFile=async event=>{
  const chosen=event.target.files?.[0];event.target.value='';if(!chosen)return;
  setBusy(true);setError('');setProblems([]);
  try{
   
   const sheet=readBankSheet((await readXlsxFile(chosen)).map(row=>row.map(cell=>cell===null||cell===undefined?'':cell)));
   if(!sheet.count){setError('The Excel has no employee bank detail line.');return;}
   const here=new Map(everyone.map(person=>[String(person.number),person]));
   const preview=[...sheet.goodLines.map(line=>{const person=here.get(String(line.number)),record={...line,name:person?.name||''};
     return !person?{row:line.line,record,status:'problem',reason:`Not a person of ${site.site} in Employee Master`}
      :!person.master?{row:line.line,record,status:'problem',reason:'Set this employee’s salary master first; the bank import changes bank details only'}
      :{row:line.line,record,status:'existing',reason:'Only bank name, account number and IFSC will update'};}),
    ...sheet.problems.map(problem=>({row:problem.line,record:{employeeId:problem.employeeId},status:'problem',reason:problem.problem}))].sort((a,b)=>a.row-b.row);
   setBankImporting({name:chosen.name,preview});setBankSelected(defaultImportSelection(preview,{tickExisting:true}));
  }catch(e){setError(e.message||'This file could not be read as an Excel workbook.');}finally{setBusy(false);}
 };
 const saveBankImport=async lines=>{
  setBusy(true);setError('');setProblems([]);
  try{const saved=await ask('/api/salary/master/bank',{method:'POST',body:JSON.stringify({site:site.site,lines})});setBankImporting(null);onChanged(`Bank details imported for ${site.site}: ${saved.changed} employees updated${saved.unchanged?`, ${saved.unchanged} already matched`:''}. Salary Processing will use these details employee-wise.`);}
  catch(e){setError(e.message);setProblems(e.problems||[]);}finally{setBusy(false);}
 };
 const set=key=>event=>{const value=event.target.value;setForm({...form,[key]:value,...(key==='scheme'&&fixedScheme(value)?{skill:''}:{})});};
 const chosen=people.find(p=>p.number===picked);
 // Drill-down (owner, 1 Dec 2026): tiles → a group → one figure → the people → one person's line. shared/salary-master-drill.mjs.
 const [drill,setDrill]=useState({by:'designation',group:null,state:''}),listTop=useRef(null);
 const byLabel=(MASTER_GROUPS.find(([key])=>key===drill.by)||MASTER_GROUPS[0])[1];
 const inGroup=filterMaster(people,{by:drill.by,group:drill.group}),tiles=masterTiles(inGroup),groups=masterGroups(people,drill.by);
 const shownPeople=filterMaster(people,drill);
 const narrow=(next,jump=true)=>{setDrill(old=>({...old,...next}));if(jump)requestAnimationFrame(()=>listTop.current?.scrollIntoView({behavior:'smooth',block:'start'}));};
 const figure=(row,state)=>{const count=state?row[state]:row.people;
  return count?<button type="button" className="sp-figure" title={`Show ${count} ${count===1?'person':'people'}`} onClick={event=>{event.stopPropagation();narrow({group:row.total?null:row.value,state});}}>{count.toLocaleString('en-IN')}</button>:<span className="sp-zero">0</span>;};
 const groupColumns=[{key:'value',label:byLabel,value:r=>r.value},
  {key:'people',label:'People',value:r=>r.people,render:r=>figure(r,'')},{key:'complete',label:'Complete',value:r=>r.complete,render:r=>figure(r,'complete')},
  {key:'missing',label:'Missing salary details',value:r=>r.missing,render:r=>figure(r,'missing')},{key:'noBank',label:'Without bank details',value:r=>r.noBank,render:r=>figure(r,'noBank')},
  {key:'noScheme',label:'Missing scheme',value:r=>r.noScheme,render:r=>figure(r,'noScheme')},{key:'noSkill',label:'Missing skill',value:r=>r.noSkill,render:r=>figure(r,'noSkill')},
  {key:'noFixed',label:'Missing fixed salary',value:r=>r.noFixed,render:r=>figure(r,'noFixed')}];
 const TILES=[['','People','sp-tile-all'],['missing','Missing salary details','sp-tile-missing'],['noBank','Without bank details','sp-tile-bank'],['complete','Complete','sp-tile-done']];
 const tileCount={'':tiles.people,missing:tiles.missing,noBank:tiles.noBank,complete:tiles.complete};
 return <>
  {data&&<div className="sp-tiles" role="group" aria-label="Salary master summary">
   {TILES.map(([state,name,tone])=><button type="button" key={name} className={'sp-tile '+tone+(drill.state===state?' is-on':'')} aria-pressed={drill.state===state} onClick={()=>narrow({state:drill.state===state&&state?'':state})}>
    <strong>{tileCount[state].toLocaleString('en-IN')}</strong><span>{name}</span></button>)}
  </div>}
  {data&&<p className="sp-tiles-note">{drill.group?<>{byLabel} <strong>{drill.group}</strong> · {label} · {site.site}. <button type="button" className="sp-link" onClick={()=>narrow({group:null},false)}>Show all {label} people</button></>
   :<>{scheme==='ALL'?'All people':scheme==='NONE'?'The people with no salary scheme':`The ${label} people`} of {site.site} in Employee Master{scheme==='ALL'?'':` (${people.length.toLocaleString('en-IN')} of ${everyone.length.toLocaleString('en-IN')})`}. Press a tile, a group or any figure to see the people behind it.</>}
   {data.origins&&<> Built from masters: <strong>{data.origins.rule}</strong> by designation rule, <strong>{data.origins.hr}</strong> from HR Pulse (Employee Master category or joining form) · <strong>{data.origins.manual}</strong> entered by HR.</>}</p>}
  {data?.hrWarning&&<p className="cr-error" role="status">{data.hrWarning}</p>}
  {data&&data.hrConnected===false&&<p className="am-note">HR Pulse is not connected here, so salary and bank details cannot be filled from Employee Master.</p>}
  {site.role.prepare&&<details className="am-form">
   <summary>Import employee bank details from Excel</summary>
   <p className="am-note">Employee ID matches the employee. Only Bank name, Account no. and IFSC are updated; employee name is fetched from Employee Master. Salary scheme, rate, attendance, earnings and deductions are not changed. The next Salary Processing calculation uses the updated details.</p>
   <div className="am-actions"><input ref={bankFile} type="file" accept=".xlsx" hidden onChange={importBankFile}/><button type="button" disabled={busy} onClick={()=>bankFile.current?.click()}>{busy?'Reading…':'Choose the bank Excel file'}</button></div>
  </details>}
  {bankImporting&&(()=>{const lines=selectedImportRecords(bankImporting.preview,bankSelected);return <div className="am-form"><h3>Bank import preview · {bankImporting.name}</h3><p className="am-note">Check the employee-wise preview. Only ticked valid lines are saved, and only the three bank fields change.</p>
   <MasterImportPreview name={`Bank details · ${site.site}`} rowLabel="Excel line" fields={BANK_IMPORT_FIELDS} preview={bankImporting.preview} selected={bankSelected} onSelectedChange={setBankSelected} labels={UPDATE_IMPORT_LABELS}/>
   <div className="am-actions"><button type="button" disabled={busy||!lines.length} onClick={()=>void saveBankImport(lines)}>{busy?'Saving…':`Update bank details of ${lines.length} employee${lines.length===1?'':'s'}`}</button><button type="button" disabled={busy} onClick={()=>setBankImporting(null)}>Cancel</button></div></div>;})()}
  {site.role.prepare&&<details className="am-form">
   <summary>Import the salary master from Excel (optional: the master builds itself from HR Pulse and the designation rule)</summary>
   <p className="am-note">Columns: EMP ID, SCHEME (HPC, FIX or SITE_STAFF), SKILL (A to D), FIXED SALARY, OTHER INCOME (a month), PT STATE (Madhya Pradesh, Maharashtra or None), MESS UNIT (day, month or none), MESS AMOUNT, PF (Y / N), PAN, UAN, BANK, ACCOUNT NO, IFSC, AADHAAR. Employee ID and Scheme are needed; Skill is needed only for HPC, and Fixed Salary only for Non-HPC. A file with any wrong line saves nothing. Only the last four digits of Aadhaar are kept.</p>
   <div className="am-actions"><input ref={file} type="file" accept=".xlsx" hidden onChange={importFile}/><button type="button" disabled={busy} onClick={()=>file.current?.click()}>{busy?'Reading…':'Choose the Excel file'}</button></div>
  </details>}
  {importing&&(()=>{const lines=selectedImportRecords(importing.preview,importSelected);return <div className="am-form"><h3>Import preview · {importing.name}</h3><p className="am-note">Lines of people who already have a salary master line update it; the others are added. Problem lines cannot be saved. Only ticked lines are saved.</p>
   <MasterImportPreview name={`Salary master · ${site.site}`} rowLabel="Excel line" fields={IMPORT_PREVIEW_FIELDS} preview={importing.preview} selected={importSelected} onSelectedChange={setImportSelected} labels={UPDATE_IMPORT_LABELS}/>
   <div className="am-actions"><button type="button" disabled={busy||!lines.length} onClick={()=>void send(lines,'import',saved=>{setImporting(null);return `Salary master imported for ${site.site}: ${saved.saved} lines (${saved.added} new, ${saved.changed} changed).`;})}>{busy?'Saving…':`Save ${lines.length} ticked line${lines.length===1?'':'s'}`}</button><button type="button" disabled={busy} onClick={()=>setImporting(null)}>Cancel</button></div></div>;})()}
  {edit&&changed.length>0&&<div className="am-form">
   <div className="am-actions">
    <button type="button" disabled={busy||!changed.length} onClick={()=>void saveChanged()}>{busy?'Saving…':`Save ${changed.length} changed line${changed.length===1?'':'s'}`}</button>
    {changed.length>0&&<button type="button" disabled={busy} onClick={()=>setPicks({})}>Undo the choices</button>}
   </div>
  </div>}
  {error&&<p className="cr-error" role="alert">{error}</p>}
  {problems.length>0&&<ul className="cr-refused">{problems.slice(0,50).map((p,i)=><li key={i}>Line {p.line} · {p.employeeId}: {p.problem}</li>)}{problems.length>50&&<li>… and {problems.length-50} more.</li>}</ul>}
  {data&&<div className="am-actions sp-group-by" role="tablist" aria-label="Group the salary master by"><span>Group by</span>{MASTER_GROUPS.map(([key,name])=><button type="button" key={key} role="tab" aria-selected={drill.by===key} className={drill.by===key?'cr-run':''} onClick={()=>narrow({by:key,group:null},false)}>{name}</button>)}</div>}
  {data&&<ReportSection key={'sp-master-groups-'+scheme+'-'+drill.by} reportKey={'Salary master by '+byLabel} title={`Step 2 · Salary master by ${{designation:'designation',skill:'skill (A–D)',scheme:'scheme',origin:'source'}[drill.by]} · ${label} · ${site.site}`} category="salary-master-groups" dataReady={Boolean(data)} recordDateFilter={false}
   description={`One line per ${{designation:'designation',skill:'skill category',scheme:'scheme',origin:'source'}[drill.by]}, for the ${scheme==='NONE'?'people with no salary scheme':label+' people'}. Press a line for its people, or a figure for just those people.`}
   rows={groups.length?[...groups,masterGroupTotal(groups)]:[]} columns={groupColumns} rowKey={r=>r.total?'total':r.value} isTotalRow={r=>Boolean(r.total)}
   rowClassName={r=>r.total?'tt-total':r.value===drill.group?'report-row-picked':''} onRowClick={r=>narrow({group:r.total?null:r.value,state:''})} emptyMessage={scheme==='NONE'?'Everybody at this location has a salary scheme.':`No ${label} person at this location.`}/>}
  <div ref={listTop} className="sp-list-top"/>
  {data&&(drill.group!==null||drill.state)&&<div className="sp-drill" role="status" aria-label="What the list shows">
   <span>Showing <strong>{shownPeople.length.toLocaleString('en-IN')}</strong> of {people.length.toLocaleString('en-IN')}:</span>
   {drill.group!==null&&<button type="button" className="sp-chip" title="Remove this filter" onClick={()=>narrow({group:null},false)}>{byLabel} = {drill.group} <b aria-hidden="true">✕</b></button>}
   {drill.state&&<button type="button" className="sp-chip" title="Remove this filter" onClick={()=>narrow({state:''},false)}>{MASTER_STATES[drill.state]} <b aria-hidden="true">✕</b></button>}
   <button type="button" className="sp-link" onClick={()=>narrow({group:null,state:''},false)}>Show everyone</button>
  </div>}
  <ReportSection key={'sp-master-'+scheme} reportKey={'Salary master '+scheme} title={`Step 3 · Salary master · ${label} · ${site.site}${drill.group!==null?' · '+drill.group:''}${drill.state?' · '+MASTER_STATES[drill.state]:''}`} category="salary-master" dataReady={Boolean(data)} recordDateFilter={false}
   description={scheme==='NONE'?'The people of the location in Employee Master with no salary scheme yet (or the group and figure chosen above). Choose HPC or Non-HPC (Fixed) for each and save: they then move to that scheme and its salary.'
    :site.role.prepare?`The ${label} people of the location in Employee Master (or the group and figure chosen above). Press a line to enter or change its salary master; changing the scheme moves the person to the other list.`
    :`The ${label} people of the location in Employee Master (or the group and figure chosen above) with the salary master line.`}
   rows={shownPeople} columns={columns} rowKey={r=>r.number} rowClassName={r=>(r.problem||r.bankProblem?'fr-has-open ':'')+(r.number===picked?'report-row-picked':'')} onRowClick={site.role.prepare?open:null}
   emptyMessage={!data?'Reading…':drill.group!==null||drill.state?'No one matches the choice above.':scheme==='NONE'?'Everybody at this location has a salary scheme.':`No ${label} person at this location.`}/>
  {chosen&&form&&site.role.prepare&&<form className="am-form" onSubmit={e=>{e.preventDefault();void send([form],'edit',()=>`Salary master of ${chosen.name} saved.`);}}>
   <h2>Salary master · {chosen.employeeId} {chosen.name}</h2>
   <div className="am-grid">
    <label>Scheme<select value={form.scheme} onChange={set('scheme')}>{SCHEMES.map(s=><option key={s} value={s}>{SCHEME_LABEL[s]}</option>)}</select></label>
    {form.scheme==='HPC'&&<label>Skill category (HPC rate)<select required value={form.skill} onChange={set('skill')}><option value="">Choose…</option>{SKILLS.map(s=><option key={s}>{s}</option>)}</select></label>}
    {fixedScheme(form.scheme)&&<label>Fixed monthly salary (₹)<input type="number" required min={1} step={1} value={form.fixedSalary} onChange={set('fixedSalary')}/></label>}
    <label>Other income per month (₹, paid pro rata)<input type="number" min={0} step={1} value={form.monthlyOtherIncome} onChange={set('monthlyOtherIncome')}/></label>
    <label>PT state<select value={form.ptState} onChange={set('ptState')}>{PT_STATES.map(s=><option key={s}>{s}</option>)}</select></label>
    <label>Mess deduction<select value={form.messUnit} onChange={set('messUnit')}>{MESS_UNITS.map(u=><option key={u} value={u}>{u==='none'?'None':'Per '+u}</option>)}</select><small>HR Pulse's Mess Master sets it when the joining form names Camp / Non-Camp or the mess plan</small></label>
    {form.messUnit!=='none'&&<label>Mess amount (₹)<input type="number" required min={1} step="0.5" value={form.messAmount} onChange={set('messAmount')}/></label>}
    <label>PF applicable<select value={form.pfApplicable} onChange={set('pfApplicable')}><option>Yes</option><option>No</option></select></label>
    <label>PAN<input value={form.pan} maxLength={10} onChange={set('pan')}/></label>
    <label>UAN<input value={form.uan} maxLength={12} onChange={set('uan')}/></label>
    <label>Bank name<input value={form.bankName} maxLength={80} onChange={set('bankName')}/></label>
    <label>Account no.<input value={form.accountNo} maxLength={20} onChange={set('accountNo')}/></label>
    <label>IFSC code<input value={form.ifsc} maxLength={11} onChange={set('ifsc')}/></label>
    <label>Aadhaar (only the last 4 digits are kept{chosen.master?.aadhaarLast4?`; now XXXX XXXX ${chosen.master.aadhaarLast4}`:''})<input value={form.aadhaar} maxLength={14} onChange={set('aadhaar')}/></label>
   </div>
   <div className="am-actions"><button type="submit" disabled={busy}>{busy?'Saving…':'Save salary master'}</button><button type="button" onClick={()=>{setPicked('');setForm(null);}}>Close</button></div>
  </form>}
 </>;
}

// Other income and deductions of the month: optional; skipped when there is nothing.
// everyone: the location's salary master list, read once by the page; the entries and the employee list follow the scheme.
function Adjustments({ask,site,month,scheme,people:everyone,ReportSection,onChanged}){
 const [all,setEntries]=useState(null),[hrLoans,setHrLoans]=useState(null),[form,setForm]=useState({number:'',otherIncome:'',otherDeduction:'',salaryAdvance:'',loanAdvance:'',remark:''}),[busy,setBusy]=useState(false),[error,setError]=useState('');
 useEffect(()=>{let live=true;
  ask(`/api/salary/adjustments?site=${encodeURIComponent(site.site)}&month=${month}`).then(a=>{if(live){setEntries(a.entries);setHrLoans(a.hrLoans||null);}}).catch(e=>{if(live)setError(e.message);});
  return()=>{live=false};},[]);
 const people=ofScheme(everyone||[],scheme),mine=new Set(people.map(p=>String(p.number)));
 const entries=all&&everyone?(scheme==='ALL'?all:all.filter(e=>mine.has(String(e.number)))):null;
 const columns=[{key:'number',label:'Emp. ID',value:r=>idLabel('CMPL',r.number)},{key:'name',label:'Name',value:r=>r.name},money('otherIncome','Other income'),money('otherDeduction','Other deduction'),money('salaryAdvance','Salary advance'),money('loanAdvance','Loan advance'),
  {key:'remark',label:'Remark',value:r=>r.remark},{key:'by',label:'Entered by',value:r=>r.by},{key:'at',label:'Entered on',value:r=>stamp(r.at)}];
 const set=key=>event=>setForm({...form,[key]:event.target.value});
 // A person with a loan in HR Pulse › Loan and Advances: the two boxes show HR Pulse's amounts and are not typed here (owner, 1 Dec 2026).
 const fromHr=form.number?hrLoans?.people?.[String(form.number)]:null;
 const hrCount=Object.keys(hrLoans?.people||{}).filter(n=>scheme==='ALL'||mine.has(n)).length;
 const pick=number=>{const old=(entries||[]).find(e=>e.number===number),hr=hrLoans?.people?.[String(number)];setForm(old?{number,otherIncome:old.otherIncome||'',otherDeduction:old.otherDeduction||'',salaryAdvance:hr?'':old.salaryAdvance||'',loanAdvance:hr?'':old.loanAdvance||'',remark:old.remark}:{number,otherIncome:'',otherDeduction:'',salaryAdvance:'',loanAdvance:'',remark:''});};
 const submit=async event=>{
  event.preventDefault();setBusy(true);setError('');
  try{const saved=await ask('/api/salary/adjustments',{method:'POST',body:JSON.stringify({site:site.site,month,...form})});onChanged(saved.cleared?`Entry of ${saved.name} cleared.`:`Entry of ${saved.name} saved for ${monthLabel(month)}.`);}
  catch(e){setError(e.message);}finally{setBusy(false);}
 };
 return <>
  <ReportSection key="sp-adjust" reportKey="Other income and deductions" title={`Step 2 · Other income and deductions · ${schemeName(scheme)} · ${site.site} · ${monthLabel(month)}`} category="salary-adjustments" dataReady={Boolean(entries)} recordDateFilter={false}
   description="Optional: arrears, canteen dues, a salary advance or a loan instalment. With nothing to enter, go straight to the salary sheet. Press a line to change it."
   rows={entries||[]} columns={columns} rowKey={r=>r.number} rowClassName={r=>r.number===form.number?'report-row-picked':''} onRowClick={site.role.prepare?r=>pick(r.number):null} emptyMessage={entries?'Nothing entered for this month.':'Reading…'}/>
  {hrLoans?.problem&&<p className="cr-error" role="alert">{hrLoans.problem} The salary sheet cannot be saved until HR Pulse answers.</p>}
  {hrCount>0&&<p className="am-note">{hrCount} employee{hrCount===1?' has':'s have'} a loan or salary advance in HR Pulse › Loan and Advances: the month's due is deducted from there in the salary sheet.</p>}
  {site.role.prepare&&<form className="am-form" onSubmit={submit}>
   <h2>New entry · {schemeName(scheme)} · {site.site} · {monthLabel(month)}</h2>
   <div className="am-grid">
    <label>Employee<select required value={form.number} onChange={e=>pick(e.target.value)}><option value="">Choose…</option>{people.map(p=><option key={p.number} value={p.number}>{p.name} · {p.employeeId}</option>)}</select></label>
    <label>Other income (₹)<input type="number" min={0} step={1} value={form.otherIncome} onChange={set('otherIncome')}/></label>
    <label>Other deduction (₹)<input type="number" min={0} step={1} value={form.otherDeduction} onChange={set('otherDeduction')}/></label>
    <label>Salary advance recovery (₹){fromHr?<input readOnly value={fromHr.salaryAdvance} title="From HR Pulse › Loan and Advances"/>:<input type="number" min={0} step={1} value={form.salaryAdvance} onChange={set('salaryAdvance')}/>}</label>
    <label>Loan instalment (₹){fromHr?<input readOnly value={fromHr.loanAdvance} title="From HR Pulse › Loan and Advances"/>:<input type="number" min={0} step={1} value={form.loanAdvance} onChange={set('loanAdvance')}/>}</label>
    <label>Remark<input value={form.remark} minLength={REMARK_MIN} maxLength={300} placeholder="e.g. arrears, canteen dues" onChange={set('remark')}/></label>
   </div>
   {fromHr&&<p className="am-note">This employee has a loan in HR Pulse › Loan and Advances: this month's salary advance and loan instalment come from there and are deducted in full. Change the loan in HR Pulse (Change EMI, Foreclose).</p>}
   <p className="am-note">Saving all four amounts as 0 clears the person's entry. Entries cannot change once RHR has passed the saved calculation, unless the sheet is sent back to Office HR.</p>
   {error&&<p className="cr-error" role="alert">{error}</p>}
   <button type="submit" disabled={busy}>{busy?'Saving…':'Save entry'}</button>
  </form>}
  {!site.role.prepare&&error&&<p className="cr-error" role="alert">{error}</p>}
 </>;
}

// The PF return lines (EPFO monthly return layout) or the salary TDS register of the month.
function Statutory({ask,site,month,which,ReportSection}){
 const [data,setData]=useState(null),[error,setError]=useState('');
 useEffect(()=>{let live=true;ask(`/api/salary/statutory?site=${encodeURIComponent(site.site)}&month=${month}`).then(a=>{if(live)setData(a);}).catch(e=>{if(live)setError(e.message);});return()=>{live=false};},[]);
 if(error)return <p className="cr-error" role="alert">{error}</p>;
 if(!data)return <p className="cr-progress" role="status">Reading…</p>;
 // One report for the location: both schemes, each from its saved calculation or as a preview until it is saved.
 const from=data.source==='preview'?'A preview from the salary as it works out now (HPC and Non-HPC); it is final once both calculations are saved.':data.partly?`Both schemes: ${data.source}.`:`From the saved calculation ${data.source}.`;
 if(which==='pf'){
  const s=data.pf.summary;
  const columns=[{key:'employeeId',label:'Emp. ID',value:r=>r.employeeId||''},{key:'uan',label:'UAN',value:r=>r.uan||''},{key:'name',label:'Member name',value:r=>r.name||''},money('grossWages','Gross wages'),money('epfWages','EPF wages'),money('epsWages','EPS wages'),money('edliWages','EDLI wages'),
   money('employee','EPF contribution (employee)'),money('eps','EPS contribution (employer)'),money('employerDiff','EPF–EPS difference (employer)'),{key:'ncpDays',label:'NCP days',value:r=>r.total?'':r.ncpDays},money('refund','Refund of advances')];
  const total={total:true,name:`Total · ${s.members} members`,grossWages:s.grossWages,epfWages:s.epfWages,epsWages:s.epsWages,edliWages:s.edliWages,employee:s.employee,eps:s.eps,employerDiff:s.employerDiff,refund:0};
  const download=()=>{const url=URL.createObjectURL(new Blob([data.pf.ecr],{type:'text/plain'})),a=document.createElement('a');a.href=url;a.download=`ECR-${site.site.replace(/[^A-Za-z0-9]+/g,'-')}-${month}.txt`;a.click();URL.revokeObjectURL(url);};
  return <>
   <div className="cr-summary" aria-label="PF challan summary">
    <span><strong>{inr(s.account1)}</strong> A/c 1 · EPF (employee + employer)</span><span><strong>{inr(s.account10)}</strong> A/c 10 · pension</span><span><strong>{inr(s.account2)}</strong> A/c 2 · admin charges</span>
    <span><strong>{inr(s.account21)}</strong> A/c 21 · EDLI</span><span><strong>{inr(s.total)}</strong> total to remit</span>
   </div>
   <p className="am-note">{from} Laid out as the EPFO monthly return (ECR). EPF wages are Basic up to ₹{PAY.pfCeiling.toLocaleString('en-IN')}; the employer's split (pension on wages up to ₹15,000 at 8.33%, the rest to EPF), admin and EDLI charges are worked as generally applied and are to be confirmed by the PF consultant before filing.</p>
   {data.pf.noUan>0&&<p className="cr-refused">{data.pf.noUan} member{data.pf.noUan===1?' has':'s have'} no UAN in the salary master and {data.pf.noUan===1?'is':'are'} left out of the ECR file.</p>}
   <div className="am-actions"><button type="button" disabled={!data.pf.ecr} onClick={download}>Download ECR text file</button></div>
   <ReportSection key="sp-pf" reportKey="PF return" title={`Step 2 · PF return (ECR) · ${site.site} · ${monthLabel(month)}`} category="salary-pf" recordDateFilter={false} description="One line per member on whom EPF is deducted."
    rows={data.pf.lines.length?[...data.pf.lines,total]:[]} columns={columns} rowKey={r=>r.total?'total':r.employeeId} rowClassName={r=>r.total?'tt-total':''} isTotalRow={r=>Boolean(r.total)} emptyMessage="No member with EPF in this month."/>
  </>;
 }
 const columns=[{key:'employeeId',label:'Emp. ID',value:r=>r.employeeId||''},{key:'pan',label:'PAN',value:r=>r.total?'':r.pan||'No PAN'},{key:'name',label:'Employee',value:r=>r.name||''},money('paid','Paid this month (gross + ex-gratia)'),money('tds','TDS this month'),
  money('annualIncome','Income of the year (estimated)'),money('standardDeduction','Standard deduction'),money('taxableIncome','Taxable income'),money('yearTax','Tax for the year (with cess)'),money('deductedToDate','TDS to date'),money('balance','Balance to deduct'),{key:'monthsLeft',label:'Months left',value:r=>r.total?'':r.monthsLeft}];
 const total={total:true,name:`Total · ${data.tds.lines.length} employees`,paid:data.tds.paid,tds:data.tds.tds,annualIncome:'',standardDeduction:'',taxableIncome:'',yearTax:'',deductedToDate:'',balance:''};
 return <>
  <div className="cr-summary" aria-label="TDS summary"><span><strong>{inr(data.tds.tds)}</strong> TDS this month</span><span><strong>{data.tds.deducted}</strong> employee{data.tds.deducted===1?'':'s'} with TDS</span><span><strong>{inr(data.tds.paid)}</strong> paid this month</span><span>Financial year {data.financialYear}</span></div>
  <p className="am-note">{from} New regime, year to date: months with a saved calculation at what was paid, the other months at the expected salary. The columns are those the quarterly salary TDS statement and the annual certificate need; the form numbers are to be confirmed by the CA.</p>
  {data.tds.noPan>0&&<p className="cr-refused">{data.tds.noPan} employee{data.tds.noPan===1?' has':'s have'} TDS and no PAN in the salary master.</p>}
  <ReportSection key="sp-tds" reportKey="Salary TDS register" title={`Step 2 · Salary TDS register · ${site.site} · ${monthLabel(month)}`} category="salary-tds" recordDateFilter={false} description="One line per employee on the salary sheet."
   rows={data.tds.lines.length?[...data.tds.lines,total]:[]} columns={columns} rowKey={r=>r.total?'total':r.employeeId} rowClassName={r=>r.total?'tt-total':''} isTotalRow={r=>Boolean(r.total)} emptyMessage="Nobody on the salary sheet."/>
 </>;
}

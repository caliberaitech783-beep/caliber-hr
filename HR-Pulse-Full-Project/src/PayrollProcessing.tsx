import {useRef,useEffect,useState,type FormEvent} from 'react';
import {matchesSmartSearch} from '../server/smart-search.mjs';
import {createPortal} from 'react-dom';
import './payroll.css';
import {api,downloadBlob} from './api';
import {CFG,PT_STATES,annTax,epf,pt,ptKey} from './salaryCalc';
import Payslip,{monthName,type Attendance,type PaidTraining,type PayslipData,type SalaryHeads} from './Payslip';
import {OT_PAID} from './otSwitch';

type Employee={id:string;code:string;name:string};
type LoanRecovery={amount:number;lines:{id:string;type:string;purpose:string;amount:number}[]};
type Amounts=Record<string,number>;
type Structure={month:string;amounts:Amounts;reason:string};
type Summary={paidDays:number;days:number;messDays?:number;earnings:Amounts;deductions:Amounts;gross:number;withheld:number;net:number};
type Slip=PayslipData&{structureMonth:string};
/* Gratuity (owner, 23 Dec 2026): the Gratuity of a settlement is the approved claim's amount, never typed here. */
export const gratuityNote=(claim?:{no:string;status:string;statusText:string;amount:number}|null)=>!claim?'Gratuity: no claim on record. It is paid only from an approved claim (Payroll Management › Gratuity), so it stays 0 here.'
 :claim.status==='APPROVED'?`Gratuity: ₹${claim.amount.toLocaleString('en-IN')} from approved claim ${claim.no}. It is recorded as paid with this settlement.`
 :claim.status==='PAID'?`Gratuity: claim ${claim.no} is already paid, so it stays 0 here.`
 :`Gratuity: claim ${claim.no} is ${claim.statusText.toLowerCase()}, so it stays 0 here.`;
type GratuityClaim={no:string;status:string;statusText:string;amount:number};
type Period={gratuityClaim?:GratuityClaim|null;history:Structure[];inputs:Partial<Amounts>&{statutoryReviewed?:boolean};version:number;preview:Summary|null;attendance?:Attendance|null;paidTraining?:PaidTraining|null;loanRecovery?:LoanRecovery|null;mess?:MessRule|null;salaryHeads?:(SalaryHeads&{error?:undefined})|{error:string;lines?:undefined}|null;slip:Slip|null;settlement:Amounts|null;exitMonth:string|null};
const labels:Record<string,string>={
  basic:'Basic salary',hra:'House rent allowance',fixedAllowance:'Other fixed allowance',paidDays:'Paid days',
  allowance:'Additional allowance',deduction:'Other deduction',hours:'Overtime hours',hourlyRate:'Overtime rate per hour',
  overtime:'Overtime pay',bonus:'Bonus',incentive:'Incentive',paidTraining:'Paid training',incrementArrear:'Increment arrear',loanRecovery:'Loan / advance recovery',mess:'Food (mess)',pf:'Employee PF',esic:'Employee ESIC',pt:'Professional tax',tds:'TDS',
  leaveEncashment:'Leave encashment',gratuity:'Gratuity',otherDues:'Other dues',recovery:'Recovery',alreadyPaid:'Amount already paid',net:'Settlement balance'
};
const workflows=[
  // OT is not calculated for now (src/otSwitch.ts): no Overtime calculations tab.
  {id:'structure',name:'Salary structure',fields:['basic','hra','fixedAllowance']},
  {id:'days',name:'Monthly payroll processing',fields:['paidDays']},
  {id:'revision',name:'Salary revision',fields:['basic','hra','fixedAllowance']},
  {id:'adjustments',name:'Allowances & deductions',fields:['allowance','deduction']},
  ...(OT_PAID?[{id:'overtime',name:'Overtime calculations',fields:['hours','hourlyRate']}]:[]),
  {id:'bonus',name:'Bonus & incentives',fields:['bonus','incentive']},
  {id:'slip',name:'Payslip generation',fields:[]},
  {id:'statutory',name:'PF / ESIC / PT / TDS',fields:['pf','esic','pt','tds']},
  {id:'settlement',name:'Full & final settlement',fields:['leaveEncashment','gratuity','otherDues','recovery','alreadyPaid']}
];
const money=(n:number)=>n.toLocaleString('en-IN',{style:'currency',currency:'INR'});
function summaryLines(s:Summary,heads?:SalaryHeads|null):[string,string][] {
  const name=(k:string)=>labels[k]??heads?.lines.find(l=>'head_'+l.code===k)?.name??k.replace(/^head_/,'');
  const amounts=(a:Amounts):[string,string][]=>Object.entries(a).map(([k,v])=>[name(k),money(v)]);
  return [['Paid days',s.paidDays+' / '+s.days],...amounts(s.earnings),['Gross pay',money(s.gross)],...amounts(s.deductions),['Total deductions',money(s.withheld)],['Net pay',money(s.net)]];
}
const dmy=(v:string)=>v.slice(8,10)+'-'+v.slice(5,7)+'-'+v.slice(0,4);
/** Paid Training Master (owner, 1 Dec 2026): the month's paid trainings, added to earnings by the server. */
function TrainingHint({training}:{training:PaidTraining|null}){
  if(!training?.lines.length) return <p className="payroll-training">No paid training this month (Master Configuration › Paid Training Master).</p>;
  return <div className="payroll-training" role="region" aria-label="Paid training this month">
    <p>Paid training this month: {money(training.amount)} for {training.days} day{training.days===1?'':'s'}, added to earnings. Cancel a form in Paid Training Master to take it out before finalizing.</p>
    <div className="table-scroll"><table><thead><tr>{['Training type','From','To','Days','Rate / day','Amount'].map(h=><th key={h} scope="col">{h}</th>)}</tr></thead>
      <tbody>{training.lines.map(l=><tr key={l.id}><td>{l.type}</td><td>{dmy(l.from)}</td><td>{dmy(l.to)}</td><td>{l.days}</td><td>{money(l.rate)}</td><td>{money(l.amount)}</td></tr>)}</tbody></table></div>
  </div>;
}
/** Salary Head Master (owner, 2 Dec 2026): an HPC person's heads, which replace the salary structure. */
function SalaryHeadsHint({heads}:{heads:Period['salaryHeads']}){
  if(!heads) return <p className="payroll-training">No Salary Head Master values: not HPC with a skill category, or the site has no values for the category (Other Masters › Salary Head Master). The salary structure is used.</p>;
  if(heads.error!==undefined) return <p className="payroll-training error">Salary Head Master values cannot be used: {heads.error}. The salary structure is used until the site's values are corrected.</p>;
  return <div className="payroll-training" role="region" aria-label="Salary heads this month">
    <p>Earnings from the Salary Head Master, in place of the salary structure ({heads.rule}). Per day × paid days; per month × paid days ÷ days of the month; a Reference head is not paid.</p>
    <div className="table-scroll"><table><thead><tr>{['Head','Word','Type','Rate'].map(h=><th key={h} scope="col">{h}</th>)}</tr></thead>
      <tbody>{heads.lines.map(l=><tr key={l.code}><td>{l.name}</td><td>{l.code}</td><td>{l.type==='Reference'?'Reference (not paid)':l.type}</td><td>{money(l.value)} per {l.per}</td></tr>)}</tbody></table></div>
  </div>;
}
/** Loan and Advances (owner, 1 Dec 2026): the month's instalments, deducted by the server. */
/** Mess Master (owner, 2 Dec 2026): the food (mess) deduction the server reads from the joining record and the master. */
type MessRule={messUnit:'day'|'month'|'none';messAmount:number;messRule:string};
function MessHint({mess,messDays}:{mess:MessRule|null;messDays?:number}){
  if(!mess) return <p className="payroll-training">No food (mess) deduction: the joining record has no Camp / Non-Camp or mess plan, or the site is not on Master Configuration › Mess Master.</p>;
  const rate=mess.messUnit==='day'?money(mess.messAmount)+' per paid day':mess.messUnit==='month'?money(mess.messAmount)+' per month':'no deduction';
  // Owner, 4 Dec 2026: mess is taken on a public holiday only when it is worked, and once (server/payroll.mjs messForMonth).
  return <p className="payroll-training">Food (mess) from the Mess Master: {rate} ({mess.messRule}). A public holiday takes mess only when worked, and once{messDays!==undefined?`: mess on ${messDays} day${messDays===1?'':'s'}`:''}.</p>;
}
function LoanHint({loans}:{loans:LoanRecovery|null}){
  if(!loans?.lines.length) return null;
  return <div className="payroll-training" role="region" aria-label="Loan and advance recovery this month">
    <p>Loan / advance recovery this month: {money(loans.amount)}, deducted from net pay. Change the EMI or foreclose in Payroll Management › Loan and Advances before finalizing.</p>
    <div className="table-scroll"><table><thead><tr>{['Type','Purpose','This month'].map(h=><th key={h} scope="col">{h}</th>)}</tr></thead>
      <tbody>{loans.lines.map(l=><tr key={l.id}><td>{l.type}</td><td>{l.purpose||'—'}</td><td>{money(l.amount)}</td></tr>)}</tbody></table></div>
  </div>;
}
function Breakdown({summary,heads}:{summary:Summary;heads?:SalaryHeads|null}){
  return <div className="table-scroll"><table><tbody>{summaryLines(summary,heads).map(([label,value])=><tr key={label}><th scope="row">{label}</th><td>{value}</td></tr>)}</tbody></table></div>;
}
type Verified={valid:boolean;ref?:string;name?:string;code?:string;month?:string;paidDays?:number;gross?:number;net?:number;signature?:'valid'|'changed'|'unsigned'|'unchecked'};
const SIGNATURE_NOTE:Record<string,string>={valid:'Digital signature checked: nothing on this payslip was changed after it was issued.',
  changed:'Warning: the digital signature does not match. This payslip was changed after it was issued; tell the payroll head.',
  unsigned:'This payslip was issued without a digital signature.',unchecked:'The digital signature could not be checked: the server has no signing key.'};
/** Payroll › Verify a payslip: the reference and code printed with the payslip's QR, checked against the issued slip. */
export function VerifySlip({grant}:{grant:string}){
  // Month + Employee ID build the reference (owner, 3 Dec 2026: "add month selector in verify payslip too"); a full
  // reference typed or pasted in the Employee ID box (PSL/2026-11/CMLL1234) is used as it is.
  const [month,setMonth]=useState(()=>lastMonth());
  const [ref,setRef]=useState(''),[code,setCode]=useState(''),[result,setResult]=useState<Verified|null>(null);
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  const typed=ref.trim(),fullRef=/^PSL\//i.test(typed);
  async function check(e:FormEvent<HTMLFormElement>){
    e.preventDefault();setBusy(true);setError('');setResult(null);
    const verify=fullRef?typed:`PSL/${month}/${typed.toUpperCase()}`;
    try{setResult(await api<Verified>(grant,'payroll?'+new URLSearchParams({verify,code:code.trim()})));}
    catch(err){setError((err as Error).message);}finally{setBusy(false);}
  }
  return <details className="payroll-verify-box"><summary>Verify a payslip</summary>
    <p>Choose the payslip's month, enter the Employee ID and the code printed beside the payslip's QR (a bank or landlord may read them out). The full reference (PSL/2026-11/CMLL00000) can also be entered in place of the Employee ID.</p>
    <form className="payroll-verify" onSubmit={check}>
      <label>Month<input type="month" required={!fullRef} disabled={fullRef} value={month} onChange={e=>{if(e.target.value)setMonth(e.target.value);}}/></label>
      <label>Employee ID or reference<input required value={ref} onChange={e=>setRef(e.target.value)} placeholder="CMLL00000"/></label>
      <label>Verification code<input required value={code} onChange={e=>setCode(e.target.value)} placeholder="7KQ2M-9XD4P"/></label>
      <button disabled={busy}>Verify</button>
    </form>
    {error&&<p className="error" role="alert">{error}</p>}
    {result&&(result.valid?<p role="status" className="payroll-verify-result ok">Genuine: {result.ref}, {result.name} ({result.code}), {monthName(result.month!)}, paid days {result.paidDays}, gross {money(result.gross!)}, net pay {money(result.net!)}. Check that these match the paper.{result.signature&&<><br/>{SIGNATURE_NOTE[result.signature]}</>}</p>
      :<p role="status" className="payroll-verify-result bad">Not genuine: no payslip issued by Caliber HR has this reference and code.</p>)}
  </details>;
}

type Site={id:string;name:string};
/** The sites of the login, for the site-wide payslip panels. */
function useSites(grant:string,setError:(s:string)=>void){
  const [sites,setSites]=useState<Site[]>([]),[site,setSite]=useState('');
  useEffect(()=>{let current=true;api<Site[]>(grant,'payroll?sites=1').then(rows=>{if(current){const list=Array.isArray(rows)?rows:[];setSites(list);setSite(list[0]?.id||'');}}).catch(e=>{if(current)setError(e.message);});return ()=>{current=false;};},[grant,setError]);
  return {sites,site,setSite,siteName:sites.find(s=>s.id===site)?.name||'this site'};
}
const base64Blob=(data:string,type:string)=>new Blob([Uint8Array.from(atob(data),c=>c.charCodeAt(0))],{type});

type BulkLine={code:string;name:string;status:'issued'|'review'|'skipped'|'already';reason?:string;paidDays?:number;net?:number};
type BulkPage={site:string;month:string;total:number;done:number;next:number|null;results:BulkLine[]};
const BULK_STATUS:Record<BulkLine['status'],string>={issued:'Payslip issued',review:'Review deductions',skipped:'Not generated',already:'Already issued'};
/**
 * Payroll › Bulk payslips (owner, 3 Dec 2026): finalize every ready employee of a site and month in one go (paid days from
 * HR, else the locked Final Report), then download every payslip as PAN-locked PDFs in one ZIP or print them all.
 */
/** The month before today's, as YYYY-MM: last month's salary is processed this month. */
export function lastMonth(today=new Date()){
  const d=new Date(today.getFullYear(),today.getMonth()-1,1);
  return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0');
}
export function BulkSlips({grant}:{grant:string}){
  const [error,setError]=useState('');
  // Its own month (owner, 3 Dec 2026: "add a month selector in bulk payslips", then "make month default to last month").
  const [month,setMonth]=useState(()=>lastMonth());
  const {sites,site,setSite,siteName}=useSites(grant,setError);
  const [busy,setBusy]=useState(''),[progress,setProgress]=useState(''),[lines,setLines]=useState<BulkLine[]|null>(null),[zipNote,setZipNote]=useState('');
  const [printing,setPrinting]=useState<PayslipData[]|null>(null);
  useEffect(()=>{setLines(null);setZipNote('');},[site,month]);
  useEffect(()=>{
    if(!printing)return;
    const done=()=>setPrinting(null);
    window.addEventListener('afterprint',done);
    window.print();
    return ()=>window.removeEventListener('afterprint',done);
  },[printing]);
  async function generate(){
    if(!window.confirm(`Generate the payslips of ${siteName} for ${monthName(month)}? Every ready employee's payroll is finalized and cannot be changed afterwards.`))return;
    setBusy('generate');setError('');setLines(null);setZipNote('');
    const all:BulkLine[]=[];
    try{
      for(let offset:number|null=0;offset!==null;){
        const page:BulkPage=await api<BulkPage>(grant,'payroll','POST',{action:'bulkFinalize',site,month,offset});
        all.push(...page.results);
        setProgress(`Checked ${page.done} of ${page.total} employees…`);
        offset=page.next;
      }
    }catch(e){setError((e as Error).message);}
    finally{setLines(all);setProgress('');setBusy('');}
  }
  async function downloadZip(){
    setBusy('zip');setError('');setZipNote('');
    try{
      const r=await api<{name:string;data:string;count:number;noPan:string[]}>(grant,'payroll?'+new URLSearchParams({bulk:'zip',site,month}));
      downloadBlob(r.name,base64Blob(r.data,'application/zip'));
      setZipNote(`Downloaded ${r.count} payslip PDF${r.count===1?'':'s'}. Each opens with that employee's PAN in capital letters.${r.noPan.length?` Left out, no valid PAN (${r.noPan.length}): ${r.noPan.join(', ')}.`:''}`);
    }catch(e){setError((e as Error).message);}finally{setBusy('');}
  }
  async function printAll(){
    setBusy('print');setError('');
    try{setPrinting((await api<{slips:PayslipData[]}>(grant,'payroll?'+new URLSearchParams({bulk:'slips',site,month}))).slips);}
    catch(e){setError((e as Error).message);}finally{setBusy('');}
  }
  const count=(s:BulkLine['status'])=>lines?.filter(l=>l.status===s).length??0;
  const open=lines?.filter(l=>l.status==='review'||l.status==='skipped')??[];
  return <details className="payroll-send payroll-bulk" open><summary>Bulk payslips (joined employees, calculated here)</summary>
    <p>For every employee of the site in {monthName(month)}: paid days are those saved by HR, else the locked Final Report; PF / ESIC / PT / TDS must already be reviewed and saved. Ready employees are finalized and their payslips issued; the rest are listed with the reason.</p>
    <div className="payroll-verify"><label>Site<select value={site} onChange={e=>setSite(e.target.value)}>{sites.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
      <label>Month<input type="month" value={month} disabled={!!busy} onChange={e=>{if(e.target.value)setMonth(e.target.value);}}/></label>
      <button className="primary" disabled={!!busy||!site||!month} onClick={()=>void generate()}>{busy==='generate'?'Generating…':'Generate payslips'}</button>
      <button disabled={!!busy||!site||!month} onClick={()=>void downloadZip()}>{busy==='zip'?'Preparing…':'Download all PDFs (ZIP)'}</button>
      <button disabled={!!busy||!site||!month} onClick={()=>void printAll()}>{busy==='print'?'Preparing…':'Print all'}</button></div>
    {progress&&<p role="status">{progress}</p>}
    {error&&<p className="error" role="alert">{error}</p>}
    {zipNote&&<p role="status" className="payroll-verify-result ok">{zipNote}</p>}
    {lines&&<>
      <p role="status" className="payroll-verify-result ok">{siteName}, {monthName(month)}: {count('issued')} payslip{count('issued')===1?'':'s'} issued, {count('already')} already issued, {count('review')} to review, {count('skipped')} not generated.</p>
      {open.length>0&&<div className="table-scroll"><table><thead><tr><th>Employee ID</th><th>Name</th><th>Status</th><th>Reason</th></tr></thead>
        <tbody>{open.map(l=><tr key={l.code+l.name}><td>{l.code}</td><td>{l.name}</td><td>{BULK_STATUS[l.status]}</td><td>{l.reason}</td></tr>)}</tbody></table></div>}
    </>}
    {printing&&createPortal(<div className="payroll-print payroll-print-bulk">{printing.map(s=><Payslip key={s.ref||s.employee.code} slip={s}/>)}</div>,document.body)}
  </details>;
}

type SheetPerson={number:string;hasPan:boolean;slip:PayslipData};
type SheetResult={site:string;month:string;sheets:{scheme:string;calcNo:string;stage:string;approved:boolean}[];people:SheetPerson[]};
/**
 * Payslips from Salary Processing (owner, 12 Dec 2026): every person on the site's saved Pulse-II salary sheets,
 * imported Employee Master employees and drivers included, with the sheet's own figures (server/sheet-payslips.mjs).
 */
export function SheetSlips({grant}:{grant:string}){
  const [error,setError]=useState('');
  const [month,setMonth]=useState(()=>lastMonth());
  const {sites,site,setSite,siteName}=useSites(grant,setError);
  const [busy,setBusy]=useState(''),[result,setResult]=useState<SheetResult|null>(null),[search,setSearch]=useState(''),[note,setNote]=useState('');
  const [open,setOpen]=useState<SheetPerson|null>(null),[printing,setPrinting]=useState<PayslipData[]|null>(null);
  const shown=useRef<HTMLDivElement>(null);
  useEffect(()=>{shown.current?.scrollIntoView?.({behavior:'smooth',block:'start'});},[open]);
  useEffect(()=>{setResult(null);setOpen(null);setNote('');setError('');},[site,month]);
  useEffect(()=>{
    if(!printing)return;
    const done=()=>setPrinting(null);
    window.addEventListener('afterprint',done);
    window.print();
    return ()=>window.removeEventListener('afterprint',done);
  },[printing]);
  const query=(form:string,more:Record<string,string>={})=>'payroll?'+new URLSearchParams({sheet:form,site,month,...more});
  async function run(what:string,task:()=>Promise<void>){
    setBusy(what);setError('');setNote('');
    try{await task();}catch(e){setError((e as Error).message);}finally{setBusy('');}
  }
  const show=()=>run('show',async()=>{setResult(null);setOpen(null);setResult(await api<SheetResult>(grant,query('slips')));});
  const zip=()=>run('zip',async()=>{
    const r=await api<{name:string;data:string;count:number;noPan:string[]}>(grant,query('zip'));
    downloadBlob(r.name,base64Blob(r.data,'application/zip'));
    setNote(`Downloaded ${r.count} payslip PDF${r.count===1?'':'s'}. Each opens with that employee's PAN in capital letters.${r.noPan.length?` Left out, no valid PAN (${r.noPan.length}): ${r.noPan.join(', ')}.`:''}`);
  });
  const pdf=(p:SheetPerson)=>run('pdf',async()=>{
    const r=await api<{name:string;data:string}>(grant,query('pdf',{number:p.number}));
    downloadBlob(r.name,base64Blob(r.data,'application/pdf'));
  });
  const wanted=search.trim().toLowerCase();
  const people=(result?.people||[]).filter(p=>matchesSmartSearch(wanted,p.slip.employee.code,p.slip.employee.name));
  return <details className="payroll-send payroll-bulk" open><summary>Payslips from Salary Processing (all employees)</summary>
    <p>Everyone on the salary sheet saved in Salary Processing for the site and month, imported employees and drivers included, with the same figures as the sheet. A sheet the Directors have not approved gives provisional payslips.</p>
    <div className="payroll-verify"><label>Site<select value={site} onChange={e=>setSite(e.target.value)}>{sites.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
      <label>Month<input type="month" value={month} disabled={!!busy} onChange={e=>{if(e.target.value)setMonth(e.target.value);}}/></label>
      <button className="primary" disabled={!!busy||!site} onClick={()=>void show()}>{busy==='show'?'Reading…':'Show payslips'}</button></div>
    {error&&<p className="error" role="alert">{error}</p>}
    {note&&<p role="status" className="payroll-verify-result ok">{note}</p>}
    {result&&!result.sheets.length&&<p role="status">No salary sheet is saved in Salary Processing for {siteName}, {monthName(month)}.</p>}
    {/* Above the list: under hundreds of lines it opens off screen and View seems to do nothing. */}
    {open&&<div ref={shown} style={{scrollMarginTop:90}}>
      <div className="payroll-verify"><button className="primary" onClick={()=>setPrinting([open.slip])}>Print / Save PDF</button>
        <button disabled={!!busy||!open.hasPan} onClick={()=>void pdf(open)}>Download PDF (locked by PAN)</button>
        <button onClick={()=>setOpen(null)}>Close</button></div>
      {!open.hasPan&&<p role="note">No valid PAN in Employee Master for {open.slip.employee.name}, so there is no locked PDF. Print still works.</p>}
      <Payslip slip={open.slip}/>
    </div>}
    {result&&result.sheets.length>0&&<>
      <p role="status">{result.sheets.map(s=>`${s.calcNo} (${s.stage})`).join(' · ')} · {result.people.length} payslip{result.people.length===1?'':'s'}{result.sheets.some(s=>!s.approved)?' · provisional until the Directors approve':''}</p>
      <div className="payroll-verify"><label>Find<input value={search} placeholder="Employee ID or name" data-smart-search onChange={e=>setSearch(e.target.value)}/></label>
        <button disabled={!!busy} onClick={()=>void zip()}>{busy==='zip'?'Preparing…':'Download all PDFs (ZIP)'}</button>
        <button disabled={!!busy||!result.people.length} onClick={()=>setPrinting(result.people.map(p=>p.slip))}>Print all</button></div>
      <div className="table-scroll"><table data-smart-print-list="sheet-payslips"><thead><tr><th>Employee ID</th><th>Name</th><th>Designation</th><th>Paid days</th><th>Gross</th><th>Deductions</th><th>Net pay</th><th>Payslip</th></tr></thead>
        <tbody>{people.map(p=><tr key={p.slip.sheet!.calcNo+p.slip.employee.code}><td>{p.slip.employee.code}</td><td>{p.slip.employee.name}</td><td>{p.slip.employee.designation||'—'}</td>
          <td>{p.slip.paidDays}</td><td>{money(p.slip.gross)}</td><td>{money(p.slip.withheld)}</td><td>{money(p.slip.net)}</td>
          <td><button type="button" onClick={()=>setOpen(p)}>View</button></td></tr>)}</tbody></table></div>
    </>}
    {printing&&createPortal(<div className="payroll-print payroll-print-bulk">{printing.map(s=><Payslip key={s.sheet!.calcNo+s.employee.code} slip={s}/>)}</div>,document.body)}
  </details>;
}

type Sent={site:string;month:string;sent:number;parts:number;to:string[];noPan:string[]};
/** Payroll › Send to Site HR: the month's finalized payslips of a site, each PDF locked by the employee's PAN, on Telegram. */
export function SendSlips({grant}:{grant:string}){
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[result,setResult]=useState<Sent|null>(null);
  const {sites,site,setSite}=useSites(grant,setError);
  // Its own month, starting on last month like Bulk payslips (owner, 3 Dec 2026: "add month selector in send payslips too").
  const [month,setMonth]=useState(()=>lastMonth());
  useEffect(()=>setResult(null),[site,month]);
  async function send(){
    const name=sites.find(s=>s.id===site)?.name||'this site';
    if(!window.confirm(`Send every finalized payslip of ${name} for ${monthName(month)} to its Site HR on Telegram? Each PDF opens only with the employee's PAN.`))return;
    setBusy(true);setError('');setResult(null);
    try{setResult(await api<Sent>(grant,'payroll','POST',{action:'sendSlips',site,month}));}
    catch(e){setError((e as Error).message);}finally{setBusy(false);}
  }
  return <details className="payroll-send"><summary>Send payslips to Site HR on Telegram</summary>
    <p>Every finalized payslip of the site for {monthName(month)} goes to the site's HR Manager (Approval Master › Hierarchy) on the CALIBER HR bot, ten PDFs per message, to forward to each employee. Each PDF opens only with that employee's PAN.</p>
    <div className="payroll-verify"><label>Site<select value={site} onChange={e=>setSite(e.target.value)}>{sites.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
      <label>Month<input type="month" value={month} disabled={busy} onChange={e=>{if(e.target.value)setMonth(e.target.value);}}/></label>
      <button className="primary" disabled={busy||!site||!month} onClick={()=>void send()}>Send to Site HR</button></div>
    {error&&<p className="error" role="alert">{error}</p>}
    {result&&<p role="status" className="payroll-verify-result ok">Queued {result.sent} payslip{result.sent===1?'':'s'} of {result.site} in {result.parts} Telegram message{result.parts===1?'':'s'} to {result.to.join(', ')}.
      {result.noPan.length>0&&<> Not sent, no valid PAN ({result.noPan.length}): {result.noPan.join(', ')}.</>}</p>}
  </details>;
}

/** Downloads the issued payslip as a PDF locked by the employee's PAN (made on the server, so the PAN never reaches the browser). */
async function downloadLockedPdf(grant:string,path:string,setError:(s:string)=>void){
  try{
    const {name,data}=await api<{name:string;data:string}>(grant,path+'&pdf=1');
    const bytes=Uint8Array.from(atob(data),c=>c.charCodeAt(0));
    downloadBlob(name,new Blob([bytes],{type:'application/pdf'}));
  }catch(e){setError((e as Error).message);}
}

/** The Final Report's paid days for the month, beside the paid days HR enters. */
function AttendanceHint({attendance,days}:{attendance:Attendance|null;days:number}){
  if(!attendance) return <p>No Final Report attendance for this employee number in this month.</p>;
  return <p role="note">Final Report: {attendance.paidDays} paid days from {attendance.locked} of {days} locked days
    {attendance.counts.notLocked?' ('+attendance.counts.notLocked+' not locked yet)':''}. Payroll pays the paid days entered here.
    {attendance.phRule&&<> Non-HPC public holiday rule: {attendance.phRule.worked} PH worked (paid twice), {attendance.phRule.paid} PH paid (present the day before or after), {attendance.phRule.notPaid} PH not paid (not present on either side).
      {' '}{phSplit(attendance.paidDays,attendance.phRule)} The extra day for a PH worked attracts no PF: leave it out of the PF wage when entering PF.</>}</p>;
}

/**
 * Final PH rule (owner, 5 Dec 2026): worked on the PH = 1 working day + 1 PH day (2, never 3); a PH not worked but paid =
 * 1 PH day and no working day. The paid days hold a PH worked twice and a PH paid once, so working days = paid days less
 * every PH day. The same split as Pulse-II's Final Attendance Roster (caliber-mis dayTotals).
 */
export function phSplit(paidDays:number,rule:{worked:number;paid:number}){
  const ph=rule.worked+rule.paid, working=Math.max(0,Math.round((paidDays-ph)*100)/100);
  return `Working days ${working} + PH days ${ph} = ${paidDays} paid days.`;
}

function StatutoryEstimate({summary,structure,month,onEstimate}:{summary:Summary;structure:Structure;month:string;onEstimate:(amounts:Amounts)=>void}){
  const [state,setState]=useState(''),[scheme,setScheme]=useState('STD');
  function estimate(){
    const monthNumber=Number(month.slice(5));
    const monthlySalary=Object.values(structure.amounts).reduce((sum,value)=>sum+value,0);
    const projectedTaxable=summary.gross+monthlySalary*11-CFG.std;
    onEstimate({
      pf:epf(summary.earnings.basic),
      esic:structure.amounts.basic<=CFG.esicLimit?Math.ceil(summary.earnings.basic*CFG.esicRate):0,
      pt:pt(summary.gross,ptKey(state,scheme),monthNumber),
      tds:Math.round(annTax(Math.max(0,projectedTaxable))/12)
    });
  }
  return <details><summary>Estimate using the Standard Salary master</summary>
    <p>Uses the project’s salary master and projects eleven full salary months for TDS. Review eligibility, state rules and year-to-date tax before saving.</p>
    <div className="record-form"><label>PT state<select value={state} onChange={e=>setState(e.target.value)}><option value="">Select state</option>{PT_STATES.map(s=><option key={s}>{s}</option>)}</select></label>
      <label>Standard scheme<select value={scheme} onChange={e=>setScheme(e.target.value)}><option value="STD">Standard Salary</option><option value="STDW">Standard Salary (Women)</option></select></label></div>
    <button type="button" disabled={!state} onClick={estimate}>Fill estimated deductions</button></details>;
}

export default function PayrollProcessing({grant}:{grant:string}){
  const [employees,setEmployees]=useState<Employee[]>([]),[employee,setEmployee]=useState('');
  const [tab,setTab]=useState('structure');
  const [payrollDate,setPayrollDate]=useState(()=>{
    const today=new Date();
    return [today.getFullYear(),String(today.getMonth()+1).padStart(2,'0'),String(today.getDate()).padStart(2,'0')].join('-');
  });
  // Payslip generation shows one employee's payslip of its own month, starting on last month (owner, 3 Dec 2026: "add
  // month selector in payslip download too"); the other tabs keep the Payroll date.
  const [slipMonth,setSlipMonth]=useState(()=>lastMonth());
  const month=tab==='slip'?slipMonth:payrollDate.slice(0,7);
  const [error,setError]=useState(''),[loading,setLoading]=useState(true),[retry,setRetry]=useState(0);
  useEffect(()=>{
    let current=true;
    setLoading(true);setError('');
    api<Employee[]>(grant,'payroll').then(rows=>{if(current){setEmployees(rows);setEmployee(rows[0]?.id||'');}})
      .catch(e=>{if(current)setError(e.message);}).finally(()=>{if(current)setLoading(false);});
    return ()=>{current=false;};
  },[grant,retry]);
  return <section className="data-card"><h2>Payroll Processing</h2>
    <div className="payroll-workflows" role="group" aria-label="Payroll workflows">{workflows.map(x=><button type="button" key={x.id} aria-pressed={tab===x.id} onClick={()=>setTab(x.id)}>{x.name}</button>)}</div>
    {tab==='slip'&&<><SheetSlips grant={grant}/><BulkSlips grant={grant}/><VerifySlip grant={grant}/><SendSlips grant={grant}/></>}
    {error&&<p role="alert" className="error">{error} <button onClick={()=>setRetry(retry+1)}>Retry</button></p>}
    {loading?<p role="status">Loading employees…</p>:!employees.length?<p>No employees available for payroll.</p>:<>
      <div className="record-form"><label>Employee<select value={employee} onChange={e=>setEmployee(e.target.value)}>{employees.map(e=><option key={e.id} value={e.id}>{e.code} · {e.name}</option>)}</select></label>
      {tab==='slip'?<label>Payslip month<input type="month" value={slipMonth} onChange={e=>{if(e.target.value)setSlipMonth(e.target.value);}}/></label>
        :<label>Payroll date<input type="date" value={payrollDate} onChange={e=>setPayrollDate(e.target.value)}/></label>}</div>
      {month&&employee&&<EmployeePeriod key={grant+employee+month} grant={grant} employee={employee} month={month} tab={tab}/>}</>}
  </section>;
}

function EmployeePeriod({grant,employee,month,tab}:{grant:string;employee:string;month:string;tab:string}){
  const path='payroll?'+new URLSearchParams({employee,month});
  const [data,setData]=useState<Period|null>(null),[tick,setTick]=useState(0);
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
  const [estimate,setEstimate]=useState<Amounts|null>(null),[estimateVersion,setEstimateVersion]=useState(0);
  useEffect(()=>{
    let current=true;
    api<Period>(grant,path).then(result=>{if(current)setData(result);}).catch(e=>{if(current)setError(e.message);});
    return ()=>{current=false;};
  },[grant,path,tick]);
  function reload(){setData(null);setEstimate(null);setTick(n=>n+1);setError('');}
  const effective=data?.history.find(s=>s.month<=month);
  // Salary Head Master: an HPC person with heads needs no salary structure.
  const heads=data?.salaryHeads?.lines?data.salaryHeads as SalaryHeads:null,paidBy=!!effective||!!heads;
  async function save(action:string,fields:Record<string,unknown>={}){
    if(!data||busy)return;
    setBusy(true);setError('');setNotice('');
    try{
      await api(grant,path,'POST',{action,...fields,version:data.version,structureMonth:effective?.month??null});
      setNotice(action==='finalize'?'Payroll finalized. Your payslip is ready.':'Saved.');
      reload();
    }catch(e){setError((e as Error).message);}finally{setBusy(false);}
  }
  const flow=workflows.find(x=>x.id===tab)!;
  const isStructure=tab==='structure'||tab==='revision';
  const locked=!!data?.exitMonth || (!!data?.slip && tab!=='settlement');
  const canEdit=!locked && (tab==='structure'?!data?.history.length:isStructure?!!effective:paidBy)
    && (tab!=='settlement'||!!data?.slip) && (tab!=='revision'||month>(data?.history[0]?.month??''));
  function submit(e:FormEvent<HTMLFormElement>){
    e.preventDefault();
    const form=new FormData(e.currentTarget);
    const values:Record<string,unknown>=Object.fromEntries(flow.fields.map(k=>[k,Number(form.get(k))]));
    if(tab==='revision')values.reason=form.get('reason');
    if(tab==='settlement'&&data?.slip){
      const balance=data.slip.net+Number(values.leaveEncashment)+Number(values.gratuity)+Number(values.otherDues)-Number(values.recovery)-Number(values.alreadyPaid);
      if(!window.confirm('Close payroll for this employee with a settlement balance of '+money(balance)+'?'))return;
    }
    void save(tab,values);
  }
  return <>
    {error&&<p className="error" role="alert">{error} <button onClick={reload}>Reload period</button></p>}
    {notice&&<p role="status">{notice}</p>}
    {!data?!error&&<p>Loading payroll…</p>:<>
      <h3>{flow.name}</h3>
      {data.exitMonth&&<p>Payroll closed with the {data.exitMonth} settlement.</p>}
      {!paidBy&&tab!=='structure'&&<p>Save a salary structure effective in or before this month.</p>}
      {isStructure&&data.history.length>0&&<div className="table-scroll"><table><thead><tr>{['Effective month','Basic salary','House rent allowance','Other fixed allowance','Revision reason'].map(s=><th key={s}>{s}</th>)}</tr></thead>
        <tbody>{data.history.map(s=><tr key={s.month}><td>{s.month}</td>{flow.fields.map(k=><td key={k}>{money(s.amounts[k])}</td>)}<td>{s.reason||'Initial structure'}</td></tr>)}</tbody></table></div>}
      {tab==='revision'&&!canEdit&&!locked&&effective&&<p>Select a month after the latest salary structure to record a revision.</p>}
      {tab==='statutory'&&<p>Enter the reviewed employee deductions for {month}. Save zero for any deduction that does not apply.</p>}
      {tab==='statutory'&&canEdit&&effective&&data.preview&&<StatutoryEstimate summary={data.preview} structure={effective} month={month} onEstimate={amounts=>{setEstimate(amounts);setEstimateVersion(n=>n+1);}}/>}
      {tab==='days'&&<p>Monthly salary components are prorated by paid days over the calendar days in this month.</p>}
      {tab==='days'&&!data.slip&&data.preview&&<AttendanceHint attendance={data.attendance??null} days={data.preview.days}/>}
      {tab==='days'&&!data.slip&&<TrainingHint training={data.paidTraining??null}/>}
      {tab==='days'&&!data.slip&&<LoanHint loans={data.loanRecovery??null}/>}
      {tab==='days'&&!data.slip&&<MessHint mess={data.mess??null} messDays={data.preview?.messDays}/>}
      {tab==='days'&&!data.slip&&<SalaryHeadsHint heads={data.salaryHeads??null}/>}
      {tab==='settlement'&&<p>{data.slip?'Settlement includes final monthly net pay of '+money(data.slip.net)+'. Enter amounts already paid to avoid paying them twice.':'Finalize the employee’s last payroll month to calculate the settlement.'}</p>}
      {tab==='settlement'&&!data.settlement&&<p role="note">{gratuityNote(data.gratuityClaim)}</p>}
      {tab!=='slip'&&(canEdit||(!isStructure&&paidBy&&tab!=='settlement')||data.settlement&&tab==='settlement')&&<form key={tab+'-'+data.version+'-'+estimateVersion} onSubmit={submit}>
        <div className="record-form">{flow.fields.map(k=><label key={k}>{labels[k]}{!['hours','paidDays'].includes(k)&&' (₹)'}<input name={k} type="number" min="0" max={k==='paidDays'&&data.preview?.days?data.preview.days*2:undefined} step={k==='paidDays'?0.5:0.01} required disabled={!canEdit||busy} readOnly={tab==='settlement'&&k==='gratuity'} title={tab==='settlement'&&k==='gratuity'?'From the approved gratuity claim (Payroll Management › Gratuity)':undefined}
          defaultValue={tab==='statutory'&&estimate?estimate[k]:isStructure?effective?.amounts[k]??0:tab==='settlement'?data.settlement?.[k]??(k==='gratuity'&&data.gratuityClaim?.status==='APPROVED'?data.gratuityClaim.amount:0):k==='paidDays'?data.preview?.paidDays:data.inputs[k]??0}/></label>)}
          {tab==='revision'&&<label>Revision reason<input required maxLength={500} name="reason"/></label>}</div>
        {canEdit&&<div className="form-actions"><button disabled={busy} className="primary">{tab==='settlement'?'Finalize settlement':tab==='statutory'?'Save reviewed deductions':'Save '+flow.name.toLowerCase()}</button></div>}
      </form>}
      {tab==='overtime'&&data.preview&&<p>Overtime pay: {money(data.preview.earnings.overtime)}</p>}
      {tab==='days'&&data.preview&&<><h3>{data.slip?'Finalized payroll':'Payroll preview'}</h3><Breakdown summary={data.slip??data.preview} heads={data.slip?data.slip.salaryHeads:heads}/>
        {!locked&&<div className="form-actions">{!data.inputs.statutoryReviewed&&<p>Review statutory deductions before finalizing.</p>}<button className="primary" disabled={busy||!data.inputs.statutoryReviewed} onClick={()=>{if(window.confirm('Finalize this monthly payroll and issue the payslip?'))void save('finalize');}}>Finalize monthly payroll</button></div>}</>}
      {tab==='slip'&&(data.slip?<><Payslip slip={data.slip}/>
        {createPortal(<div className="payroll-print"><Payslip slip={data.slip}/></div>,document.body)}
        <div className="form-actions"><button className="primary" onClick={()=>void downloadLockedPdf(grant,path,setError)}>Download PDF (locked by PAN)</button><button onClick={()=>window.print()}>Print</button></div></>:<p>The payslip will be available when monthly payroll is finalized.</p>)}
      {tab==='settlement'&&data.settlement&&<h3>Settlement balance {money(data.settlement.net)}</h3>}
    </>}
  </>;
}

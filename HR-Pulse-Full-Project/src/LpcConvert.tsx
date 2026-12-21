import {useEffect,useMemo,useRef,useState} from 'react';
import {listReport,printReport,readTable} from './smartPrint/smartPrintModel';
import {smartPrintAccount} from './smartPrint/smartPrintStore';
import {Play,Printer,X} from 'lucide-react';
import {api} from './api';
import {SortableHeader,useTableSort} from './sorting/SortableHeader';

/* Payroll Management › LPC Salary › Convert Non-HPC → LPC / Convert HPC → LPC. Owner, 7 Dec 2026: "the salary slip
   mentioned for LPC is ok....HPC & non_HPC ko LPC me convert karne ke liye tab do..taki click karne par sidhe lpc ka salary
   generate ho". One click reads the salary sheet saved in Pulse-II's Salary Processing for the site and month (HPC, or
   FIX = Non-HPC with Site Staff) and shows the LPC salary sheet and one conversion slip per employee, in the layout he
   approved. The server (server/lpc-convert.mjs) works every figure out. Nothing is changed: not the sheet, its approval,
   holds, bank file or any attendance. */
export type ConvertScheme='FIX'|'HPC';
type Person={number:string;code:string;name:string;designation:string;schemeLabel:string;skill:string;rateFrom?:string;
  monthDays:number;paidDays:number;fixedSalary?:number;earning:number;rate:number;unitDays?:number|null;lpcDays?:number|null;basicDays?:number;extraDays?:number;
  basic:number;otherAllowance:number;pfFixed?:boolean;epf:number;earnedOtherIncome:number;otherIncome:number;arrear:number;gross:number;sheetEpf:number;esic:number;pt:number;
  mess:number;tds:number;salaryAdvance:number;loanAdvance:number;otherDeduction:number;deductions:number;net:number;otDays?:number;phWorkedDays?:number;phPaidDays?:number|null;totalDays?:number;exGratia:number;toPay:number;
  sheetDeductions?:number;sheetNet?:number;sheetToPay?:number;problems:string[]};
type Money='epf'|'esic'|'pt'|'mess'|'tds'|'salaryAdvance'|'loanAdvance'|'otherDeduction';
/* The deduction heads, one column each (owner, 7 Dec 2026: "Kindly bifurcate Deduction head as EPF, ESIC, Professional
   Tax, Food (mess), TDS (new regime), Salary advance, Loan advance, Other deduction, Total deductions"). For Non-HPC the
   EPF is the EPF on A-Basic ("over write EPF Amount ... employee wise"); the server works total deductions and net from it. */
export const DEDUCTIONS:[Money,string][]=[['epf','EPF'],['esic','ESIC'],['pt','Professional Tax'],['mess','Food (mess)'],['tds','TDS (new regime)'],
  ['salaryAdvance','Salary advance'],['loanAdvance','Loan advance'],['otherDeduction','Other deduction']];
/* phRuleMissing: lines Pulse-II saved before a PH not worked but paid (PH-P) went to ex-gratia (owner, 7 Dec 2026, Pulse-II
   PR 783, "apply the same for LPC salary for both"): their salary still holds the PH-P; Re-run salary in Pulse-II moves it. */
type Result={site:string;misSite:string;month:string;scheme:ConvertScheme;schemeLabel:string;run:{calcNo:string;stage:string;savedBy?:string;savedAt?:string}|null;people:Person[];phRuleMissing?:number};

const rupees=(n:number)=>'₹'+Math.round(Number(n)||0).toLocaleString('en-IN');
const days=(n:number)=>(Number(n)||0).toLocaleString('en-IN',{maximumFractionDigits:2});
const monthLabel=(m:string)=>new Date(m+'-01T00:00:00').toLocaleDateString('en-IN',{month:'long',year:'numeric'});
const otherOf=(p:Person)=>(p.earnedOtherIncome||0)+(p.otherIncome||0)+(p.arrear||0);

/* The slip's own look, used on screen and in the print window (the print window has none of the app's CSS). */
export const SLIP_CSS=`.lpcs{background:#fff;color:#1d1424;border:1px solid #e3dce9;border-radius:14px;overflow:hidden;font:14px/1.5 Inter,system-ui,sans-serif;break-inside:avoid;page-break-inside:avoid;margin:0 auto 18px;max-width:720px}
.lpcs h2,.lpcs h3{margin:0;font-family:"Inter Tight",Inter,system-ui,sans-serif}
.lpcs-head{display:flex;justify-content:space-between;gap:16px;flex-wrap:wrap;padding:16px 20px;background:linear-gradient(90deg,#5b2a86,#c2187a);color:#fff;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.lpcs-head h2{font-size:19px}.lpcs-head small{display:block;opacity:.85}
.lpcs-who{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:8px 16px;padding:12px 20px;border-bottom:1px solid #e3dce9}
.lpcs-who small{display:block;color:#6b6075;font-size:11.5px}.lpcs-who b{font-weight:600}
.lpcs-sec{padding:12px 20px;border-bottom:1px solid #e3dce9}.lpcs-sec h3{font-size:14px;color:#5b2a86;margin-bottom:6px}
.lpcs table{width:100%;border-collapse:collapse}.lpcs td{padding:5px 4px;border-bottom:1px dashed #e3dce9;vertical-align:top}
.lpcs td.n{text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums}.lpcs td small{display:block;color:#6b6075;font-size:12px}
.lpcs tr.key td{font-weight:700}.lpcs tr.a td.n{color:#5b2a86}.lpcs tr.b td.n{color:#c2187a}
.lpcs-bar{display:flex;height:26px;border-radius:7px;overflow:hidden;margin:8px 0 4px;font:600 12px Inter,system-ui,sans-serif;color:#fff;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.lpcs-bar span{display:flex;align-items:center;justify-content:center;white-space:nowrap;overflow:hidden}
.lpcs-bar .a{background:#5b2a86}.lpcs-bar .b{background:#c2187a}.lpcs-bar .o{background:#1f8a4c}
.lpcs-ok{display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;padding:10px 20px;background:#f3ecf8;font-weight:600;-webkit-print-color-adjust:exact;print-color-adjust:exact}.lpcs-ok .tick{color:#1f8a4c}
.lpcs-warn{padding:8px 20px;background:#fff4e0;color:#6b4300;font-size:13px}
.lpcs-foot{padding:10px 20px;color:#6b6075;font-size:12px;margin:0}`;

function Bar({parts,total}:{parts:[string,string,number][];total:number}){
  if(!(total>0))return null;
  return <div className="lpcs-bar" role="img" aria-label={parts.map(p=>`${p[1]} ${rupees(p[2])}`).join(', ')}>
    {parts.filter(p=>p[2]>0).map(p=><span key={p[0]} className={p[0]} style={{width:`${p[2]/total*100}%`}}>{p[2]/total>.14?rupees(p[2]):''}</span>)}
  </div>;
}

/** One employee's LPC conversion slip, as the owner approved it on 7 Dec 2026. */
export function ConvertSlip({p,result}:{p:Person;result:Result}){
  const hpc=result.scheme==='HPC',other=otherOf(p);
  const row=(label:string,value:string,note?:string,cls?:string)=><tr className={cls}><td>{label}{note&&<small>{note}</small>}</td><td className="n">{value}</td></tr>;
  const epfChanged=!hpc&&p.epf!==p.sheetEpf;
  return <article className="lpcs" aria-label={`LPC conversion slip of ${p.name}`}>
    <div className="lpcs-head"><div><small>Caliber · Payroll Management</small><h2>LPC conversion slip · {hpc?'HPC':'Non-HPC'}</h2></div>
      <div><small>Salary month</small><b>{monthLabel(result.month)}</b><small>{result.site}{result.run?.calcNo?` · ${result.run.calcNo}`:''}</small></div></div>
    <div className="lpcs-who">
      <div><small>Employee</small><b>{p.name}</b></div><div><small>Employee ID</small><b>{p.code}</b></div><div><small>Designation</small><b>{p.designation||'—'}</b></div>
      <div><small>Skill category · wage rate</small><b>{p.skill||'—'} · {p.rate?rupees(p.rate)+' a day':'no rate'}</b></div>
      <div><small>Paid days / month days</small><b>{days(p.paidDays)} / {p.monthDays}</b></div>
    </div>
    {p.problems.length>0&&<p className="lpcs-warn">{p.problems.join('; ')}</p>}
    <section className="lpcs-sec"><h3>1 · Salary as made (salary sheet, unchanged)</h3><table><tbody>
      {hpc?row('Earned wages',rupees(p.earning),`${rupees(p.rate)} × ${days(p.paidDays)} paid days`)
        :<>{row('Fixed monthly salary',rupees(p.fixedSalary||0))}{row('Earned salary',rupees(p.earning),`${rupees(p.fixedSalary||0)} ÷ ${p.monthDays} × ${days(p.paidDays)} paid days`)}</>}
      {p.earnedOtherIncome>0&&row('Other income (monthly)',rupees(p.earnedOtherIncome))}
      {p.otherIncome>0&&row('Other income (this month)',rupees(p.otherIncome))}
      {p.arrear>0&&row('Arrear',rupees(p.arrear))}
      {row('Gross earning',rupees(p.gross),undefined,'key')}
    </tbody></table></section>
    <section className="lpcs-sec"><h3>2 · LPC conversion</h3><table><tbody>
      {hpc?<>
        {row('Basic days',`${days(p.basicDays||0)} days`,'paid days, at most 26')}
        {row('Days above 26 (x)',`${days(p.extraDays||0)} days`)}
        {row('A-Basic',rupees(p.basic),p.rate?`${rupees(p.rate)} × ${days(p.basicDays||0)} days`:undefined,'a key')}
        {row('B-Other allowance',rupees(p.otherAllowance),p.extraDays?`${rupees(p.rate)} × ${days(p.extraDays)} days`:'none: 26 days or fewer, basic kept as it is','b key')}
        {other>0&&row('Other columns',rupees(other),'in their place, as in the salary')}
      </>:<>
        {row('Earned salary ÷ wage rate',p.unitDays==null?'—':`${days(p.unitDays)} days`,p.rate?`${rupees(p.earning)} ÷ ${rupees(p.rate)}`:undefined)}
        {row('LPC days',p.lpcDays==null?'—':`${p.lpcDays} days`,`the whole days${(p.unitDays||0)>=27?', at most 26':''}`)}
        {row('A-Basic',rupees(p.basic),p.rate?`${rupees(p.rate)} × ${p.lpcDays} days`:undefined,'a key')}
        {row('B-Other allowance',rupees(p.otherAllowance),`${(p.unitDays||0)>=27?'the days above 26 and the decimal':'the decimal'} · ${rupees(p.earning)} − ${rupees(p.basic)}`,'b key')}
        {other>0&&row('Other columns',rupees(other),'in their place, as in the salary')}
        {row('EPF on A-Basic',rupees(p.epf||0),p.pfFixed?'A-Basic above ₹25,000: fixed ₹3,000':`12% of ${rupees(p.basic)}`)}
      </>}
    </tbody></table>
    <Bar parts={[['a','A-Basic',p.basic],['b','B-Other allowance',p.otherAllowance],['o','Other columns',other]]} total={p.gross}/></section>
    <div className="lpcs-ok"><span>A-Basic + B-Other allowance{other>0?' + other columns':''} = {rupees(p.basic+p.otherAllowance+other)}</span><span className="tick">{p.basic+p.otherAllowance+other===p.gross?`= Gross ${rupees(p.gross)} ✓`:`Gross ${rupees(p.gross)}`}</span></div>
    <section className="lpcs-sec"><h3>3 · Deductions and pay</h3><table><tbody>
      {DEDUCTIONS.map(([key,label])=>key==='epf'
        ?row('EPF',rupees(p.epf),hpc?'as on the salary sheet':epfChanged?`on A-Basic · salary sheet ${rupees(p.sheetEpf)}`:'on A-Basic',hpc?undefined:'a')
        :p[key]>0?<tr key={key}><td>{label}</td><td className="n">{rupees(p[key])}</td></tr>:null)}
      {row('Total deductions',rupees(p.deductions),epfChanged&&p.sheetDeductions!=null?`salary sheet ${rupees(p.sheetDeductions)}`:undefined,'key')}
      {row('Net pay',rupees(p.net),epfChanged&&p.sheetNet!=null?`salary sheet ${rupees(p.sheetNet)}`:undefined,'key')}
      {row('OT days',days(p.otDays||0))}
      {row('PH worked (ex-gratia days)',days(p.phWorkedDays||0))}
      {row('PH not worked (ex-gratia days)',p.phPaidDays==null?'—':days(p.phPaidDays),p.phPaidDays==null?'sheet saved before: Re-run salary in Pulse-II':'not in the salary, paid as ex-gratia')}
      {row('Total days',days(p.totalDays||0))}
      {row('Ex-gratia',rupees(p.exGratia))}
      {row('Total pay',rupees(p.toPay),epfChanged&&p.sheetToPay!=null?`salary sheet ${rupees(p.sheetToPay)}`:undefined,'key')}
    </tbody></table></section>
    <p className="lpcs-foot">From the salary sheet saved in Pulse-II Salary Processing{result.run?.calcNo?` (${result.run.calcNo})`:''}. {hpc?'Deductions, net and to pay are exactly as made.':'EPF is worked on A-Basic and replaces the sheet\'s EPF; total deductions, net and to pay follow it. Every other deduction is as made.'} The salary sheet in Pulse-II and the attendance are not changed.</p>
  </article>;
}

/* Opens the print window with the slips given; the browser's print dialog chooses the printer. */
function printSlips(html:string,title:string){
  const win=window.open('','_blank');
  if(!win)return false;
  const esc=(s:string)=>s.replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]!));
  win.document.write(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style>@page{size:A4;margin:10mm}body{margin:0;padding:8px;background:#fff}
${SLIP_CSS}
table.sheet{width:100%;border-collapse:collapse;font:11px Inter,system-ui,sans-serif}table.sheet :is(th,td){border:1px solid #ccc;padding:3px 4px;text-align:left}table.sheet .n{text-align:right}
@media print{.lpcs{page-break-after:always;border:0}}</style></head><body>${html}</body></html>`);
  win.document.close();win.focus();setTimeout(()=>win.print(),300);
  return true;
}

export default function LpcConvert({grant,site,month,scheme}:{grant:string;site:string;month:string;scheme:ConvertScheme}){
  const [result,setResult]=useState<Result|null>(null);
  const [loading,setLoading]=useState(false);
  const [error,setError]=useState('');
  const [open,setOpen]=useState<Person|null>(null);
  const [printAll,setPrintAll]=useState(false);
  const hidden=useRef<HTMLDivElement>(null);
  const label=scheme==='HPC'?'HPC':'Non-HPC';
  useEffect(()=>{setResult(null);setError('');setOpen(null);},[site,month,scheme]);
  const generate=async()=>{
    setLoading(true);setError('');setOpen(null);
    try{setResult(await api<Result>(grant,`lpc-salary?site=${encodeURIComponent(site)}&month=${month}&convert=${scheme}`));}
    catch(e){setResult(null);setError((e as Error).message);}
    finally{setLoading(false);}
  };
  // Print all: the slips are drawn once, hidden, and their markup goes to the print window.
  useEffect(()=>{
    if(!printAll||!hidden.current||!result)return;
    if(!printSlips(hidden.current.innerHTML,`LPC slips ${label} ${result.site} ${result.month}`))setError('The browser blocked the print window. Allow pop-ups for HR Pulse and press Print again.');
    setPrintAll(false);
  },[printAll,result,label]);
  const people=result?.people||[];
  const valueOf=(p:Person,key:string)=>key==='employee'?p.code:key==='other'?otherOf(p):(p as unknown as Record<string,unknown>)[key];
  const {sorted,sort,onSort}=useTableSort(people,valueOf);
  const total=useMemo(()=>{const sum=(f:(p:Person)=>number)=>people.reduce((a,p)=>a+(Number(f(p))||0),0);
    return {earning:sum(p=>p.earning),basic:sum(p=>p.basic),otherAllowance:sum(p=>p.otherAllowance),other:sum(otherOf),gross:sum(p=>p.gross),
      ...Object.fromEntries(DEDUCTIONS.map(([key])=>[key,sum(p=>p[key])])) as Record<Money,number>,deductions:sum(p=>p.deductions),net:sum(p=>p.net),
      otDays:sum(p=>p.otDays||0),phWorkedDays:sum(p=>p.phWorkedDays||0),phPaidDays:sum(p=>p.phPaidDays||0),totalDays:sum(p=>p.totalDays||0),exGratia:sum(p=>p.exGratia),toPay:sum(p=>p.toPay)};},[people]);
  const head=(key:string,text:string,numeric=true)=><SortableHeader key={key} label={text} sortKey={key} sort={sort} onSort={onSort} scope="col" className={numeric?'n':undefined}/>;
  const withProblems=people.filter(p=>p.problems.length);
  const hpc=scheme==='HPC';
  return <div className="lpc-convert">
    <div className="lpc-generate">
      <button type="button" className="lpc-go" disabled={!site||loading} onClick={()=>void generate()}><Play/>{loading?'Generating…':`Generate ${label} LPC salary`}</button>
      <span>{!site?'Choose a site.':`Reads the ${label} salary sheet saved in Pulse-II Salary Processing for ${monthLabel(month)} and converts it to LPC. The salary and the attendance are not changed.`}</span>
    </div>
    {error&&<p className="error" role="alert">{error}</p>}
    {result&&!result.run&&<p className="lpc-empty">No {label} salary sheet is saved in Pulse-II Salary Processing for {result.site}, {monthLabel(result.month)}.</p>}
    {result?.run&&<>
      <p className="lpc-runline"><b>{result.run.calcNo}</b> · {result.run.stage} · {result.misSite||result.site} · {monthLabel(result.month)} · {people.length} employees
        <span className="lpc-actions">
          <button type="button" onClick={()=>{const t=document.querySelector<HTMLTableElement>('.lpc-convert table.lpc-table');if(!t)return;const read=readTable(t);
            printReport(listReport({title:`LPC salary ${label}`,subtitle:`${result.site} · ${monthLabel(result.month)} · ${result.run!.calcNo}`,labels:read.columns.map(column=>column.label),rows:read.rows.map(row=>read.columns.map(column=>row[column.key])),totals:t.tFoot?.rows.length||0,printedBy:smartPrintAccount().name}));}}><Printer/>Print LPC sheet</button>
          <button type="button" disabled={!people.length} onClick={()=>setPrintAll(true)}><Printer/>Print all slips ({people.length})</button>
        </span></p>
      <div className="lpc-kpis">
        <div><small>{hpc?'Earned wages':'Earned salary'}</small><b>{rupees(total.earning)}</b></div>
        <div><small>A-Basic</small><b>{rupees(total.basic)}</b></div>
        <div><small>B-Other allowance</small><b>{rupees(total.otherAllowance)}</b></div>
        <div><small>Gross (as made)</small><b>{rupees(total.gross)}</b></div>
        <div><small>{hpc?'EPF (as made)':'EPF on A-Basic'}</small><b>{rupees(total.epf)}</b></div>
        <div><small>Total deductions</small><b>{rupees(total.deductions)}</b></div>
        <div><small>Net pay</small><b>{rupees(total.net)}</b></div>
      </div>
      {(result.phRuleMissing||0)>0&&<p className="lpc-warn" role="status">{result.phRuleMissing===people.length?'This salary sheet was':`${result.phRuleMissing} line${result.phRuleMissing===1?' was':'s were'}`} saved in Pulse-II before a PH not worked but paid (PH-P) moved from the salary to ex-gratia: {result.phRuleMissing===people.length?'its':'their'} earned salary, A-Basic and gross still hold the PH-P. Re-run salary (OTP) in Pulse-II Salary Processing, then Generate again.</p>}
      {withProblems.length>0&&<p className="lpc-warn">{withProblems.length} line{withProblems.length>1?'s':''} to check: {withProblems.slice(0,6).map(p=>`${p.code} (${p.problems.join('; ')})`).join(' · ')}{withProblems.length>6?' …':''}</p>}
      <div className="table-scroll"><table className="lpc-table" data-smart-print-list={hpc?'lpc-convert-hpc':'lpc-convert-non-hpc'} aria-label={`${label} LPC salary`}>
        <thead><tr>{head('employee','Employee',false)}{head('name','Name',false)}{head('designation','Designation',false)}{head('skill','Category',false)}{head('rate','Wage rate')}{head('paidDays','Paid days')}
          {hpc?<>{head('basicDays','Basic days (max 26)')}{head('extraDays','Days above 26')}{head('earning','Earned wages')}</>
            :<>{head('earning','Earned salary')}{head('unitDays','Earned ÷ rate')}{head('lpcDays','LPC days')}</>}
          {head('basic','A-Basic')}{head('otherAllowance','B-Other allowance')}{head('other','Other columns')}{head('gross','Gross')}
          {DEDUCTIONS.map(([key,text])=>head(key,text))}{head('deductions','Total deductions')}{head('net','Net pay')}
          {head('otDays','OT days')}{head('phWorkedDays','PH worked (ex-gratia days)')}{head('phPaidDays','PH not worked (ex-gratia days)')}{head('totalDays','Total days')}{head('exGratia','Ex-gratia')}{head('toPay','Total pay')}</tr></thead>
        <tbody>{sorted.map(p=><tr key={p.number||p.code} className={p.problems.length?'lpc-problem':undefined}>
          <td><button type="button" className="lpc-link" onClick={()=>setOpen(p)}>{p.code}</button></td><td>{p.name}</td><td>{p.designation||'—'}</td><td>{p.skill||'—'}</td>
          <td className="n">{p.rate?rupees(p.rate):'—'}</td><td className="n">{days(p.paidDays)}</td>
          {hpc?<><td className="n">{days(p.basicDays||0)}</td><td className="n">{p.extraDays?days(p.extraDays):'—'}</td><td className="n">{rupees(p.earning)}</td></>
            :<><td className="n">{rupees(p.earning)}</td><td className="n">{p.unitDays==null?'—':days(p.unitDays)}</td><td className="n">{p.lpcDays??'—'}</td></>}
          <td className="n">{rupees(p.basic)}</td><td className="n">{p.otherAllowance?rupees(p.otherAllowance):'—'}</td><td className="n">{otherOf(p)?rupees(otherOf(p)):'—'}</td><td className="n">{rupees(p.gross)}</td>
          {DEDUCTIONS.map(([key])=><td key={key} className="n" title={key==='epf'&&!hpc&&p.epf!==p.sheetEpf?`Salary sheet EPF ${rupees(p.sheetEpf)}`:undefined}>{key==='epf'?rupees(p.epf)+(!hpc&&p.pfFixed?' *':''):p[key]?rupees(p[key]):'—'}</td>)}
          <td className="n">{rupees(p.deductions)}</td><td className="n">{rupees(p.net)}</td>
          <td className="n">{p.otDays?days(p.otDays):'—'}</td><td className="n">{p.phWorkedDays?days(p.phWorkedDays):'—'}</td><td className="n">{p.phPaidDays?days(p.phPaidDays):'—'}</td><td className="n">{days(p.totalDays||0)}</td>
          <td className="n">{p.exGratia?rupees(p.exGratia):'—'}</td><td className="n">{rupees(p.toPay)}</td></tr>)}</tbody>
        {people.length>0&&<tfoot><tr><td>Total</td><td colSpan={5}/>{hpc?<><td colSpan={2}/><td className="n">{rupees(total.earning)}</td></>:<><td className="n">{rupees(total.earning)}</td><td colSpan={2}/></>}
          <td className="n">{rupees(total.basic)}</td><td className="n">{rupees(total.otherAllowance)}</td><td className="n">{rupees(total.other)}</td><td className="n">{rupees(total.gross)}</td>
          {DEDUCTIONS.map(([key])=><td key={key} className="n">{rupees(total[key])}</td>)}<td className="n">{rupees(total.deductions)}</td><td className="n">{rupees(total.net)}</td>
          <td className="n">{days(total.otDays)}</td><td className="n">{days(total.phWorkedDays)}</td><td className="n">{days(total.phPaidDays)}</td><td className="n">{days(total.totalDays)}</td><td className="n">{rupees(total.exGratia)}</td><td className="n">{rupees(total.toPay)}</td></tr></tfoot>}
      </table></div>
      <p className="lpc-note">{hpc?'Basic days are the paid days, at most 26. When the paid days are 26 + x, the earned wages split: A-Basic for 26 days, B-Other allowance for the x days. Every other column stays as on the salary sheet.'
        :'Earned salary ÷ wage rate: the whole days, at most 26, × rate are A-Basic; the decimal and any days above 26 are B-Other allowance. * EPF fixed at ₹3,000 once A-Basic is above ₹25,000. EPF is worked on A-Basic and replaces the sheet\'s EPF (the sheet\'s EPF shows when you point at it); total deductions, net and to pay follow it. Every other deduction is as made. The salary sheet in Pulse-II is not changed.'} Click an Employee ID for the conversion slip.</p>
      {printAll&&<div ref={hidden} hidden>{people.map(p=><ConvertSlip key={p.number||p.code} p={p} result={result}/>)}</div>}
    </>}
    {open&&result&&<div className="lpc-overlay" role="dialog" aria-modal="true" aria-label={`Conversion slip of ${open.name}`} onClick={e=>{if(e.target===e.currentTarget)setOpen(null);}}>
      <div className="lpc-sheet lpc-slipbox">
        <div className="lpc-slip-tools">
          <button type="button" onClick={()=>{const el=document.querySelector('.lpc-slipbox .lpcs');if(el&&!printSlips(el.outerHTML,`LPC slip ${open.code}`))setError('The browser blocked the print window. Allow pop-ups for HR Pulse and press Print again.');}}><Printer/>Print slip</button>
          <button type="button" className="lpc-close" aria-label="Close" onClick={()=>setOpen(null)}><X/></button>
        </div>
        <ConvertSlip p={open} result={result}/>
      </div>
    </div>}
    <style>{SLIP_CSS}</style>
  </div>;
}

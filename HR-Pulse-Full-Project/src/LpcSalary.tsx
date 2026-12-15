import {useEffect,useMemo,useState} from 'react';
import {FileSpreadsheet,RefreshCw,X} from 'lucide-react';
import {siteDisplayName,siteOptions} from './siteNames';
import {api} from './api';
import {SortableHeader,useTableSort} from './sorting/SortableHeader';
import LpcConvert from './LpcConvert';
import './shift-master.css';
import './lpc-salary.css';

/* Payroll Management › LPC Salary. Owner, 7 Dec 2026: "mera salary ban gaya hai ... HPC and NON-HPC salary jo bana hai
   us ke liye 2 alag LPC salary define karna hai", the salary made in HR Pulse's Payroll Processing. Two lists of the
   payslips finalized for the site and month. Non-HPC (Site Staff with it; the owner's note): LPC days = gross ÷ wage rate,
   the whole days, at most 26; A-Basic = LPC days × rate; the rest B-Other allowance; EPF on A-Basic. HPC (the owner's note):
   basic days at most 26; the days above 26 split off the basic as Other allowance; every other column as on the payslip.
   The server (server/lpc-salary.mjs) works every figure out; this page only shows them. Nothing is changed. */
type Head={sn:number;head:string;value:number|string};
type Person={number:string;code:string;name:string;designation:string;scheme:string;skill:string;rateFrom:string;
  monthDays:number;paidDays:number;gross:number;net:number;rate:number;unitDays:number|null;lpcDays:number|null;basic:number;incentive:number;
  pfWage:number;pfFixed:boolean;epf:number;slipPf:number;heads:Head[];problems:string[]};
type HpcPerson={number:string;code:string;name:string;designation:string;scheme:string;skill:string;monthDays:number;paidDays:number;
  basicDays:number;extraDays:number;slipBasic:number;basic:number;otherAllowance:number;otherEarnings:number;gross:number;net:number;heads:Head[];problems:string[]};
type Result={site:string;month:string;hpc:HpcPerson[];nonHpc:Person[];others:{notSet:number;open:number};rates:{from:string;rates:Record<string,number>};lpcDaysMax:number};
type Site={id:string;name:string};
type Tab='convFix'|'convHpc'|'nonHpc'|'hpc'|'rates';

const rupees=(n:number)=>'₹'+Math.round(n).toLocaleString('en-IN');
const lastMonth=()=>{const d=new Date();d.setDate(1);d.setMonth(d.getMonth()-1);return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0');};
const monthLabel=(m:string)=>new Date(m+'-01T00:00:00').toLocaleDateString('en-IN',{month:'long',year:'numeric'});
const SKILL_NAME:Record<string,string>={A:'Unskilled',B:'Semi-skilled',C:'Skilled',D:'Highly skilled'};
const MONEY=/BASIC(?! DAYS)|INCENTIVE|EARNING|PF|GOVBASIC|NET|ALLOWANCE/;

function HpcList({people,month,onOpen}:{people:HpcPerson[];month:string;onOpen:(p:HpcPerson)=>void}){
  const valueOf=(p:HpcPerson,key:string)=>key==='employee'?p.code:(p as unknown as Record<string,unknown>)[key];
  const {sorted,sort,onSort}=useTableSort(people,valueOf);
  const total=useMemo(()=>{const sum=(k:keyof HpcPerson)=>people.reduce((a,p)=>a+(Number(p[k])||0),0);
    return {slipBasic:sum('slipBasic'),basic:sum('basic'),otherAllowance:sum('otherAllowance'),otherEarnings:sum('otherEarnings'),gross:sum('gross'),net:sum('net')};},[people]);
  const withProblems=people.filter(p=>p.problems.length);
  const head=(key:string,text:string,numeric=true)=><SortableHeader key={key} label={text} sortKey={key} sort={sort} onSort={onSort} scope="col" className={numeric?'n':undefined}/>;
  return <>
    <div className="lpc-kpis">
      <div><small>Basic (up to 26 days)</small><b>{rupees(total.basic)}</b></div>
      <div><small>Other allowance (days above 26)</small><b>{rupees(total.otherAllowance)}</b></div>
      <div><small>Other earnings (as on payslip)</small><b>{rupees(total.otherEarnings)}</b></div>
      <div><small>Gross (payslips)</small><b>{rupees(total.gross)}</b></div>
    </div>
    {withProblems.length>0&&<p className="lpc-warn">{withProblems.length} line{withProblems.length>1?'s':''} to check: {withProblems.slice(0,6).map(p=>`${p.code} (${p.problems.join('; ')})`).join(' · ')}{withProblems.length>6?' …':''}</p>}
    <div className="table-scroll"><table className="lpc-table" data-smart-print-list="lpc-salary-hpc" aria-label="HPC">
      <thead><tr>{head('employee','Employee',false)}{head('name','Name',false)}{head('designation','Designation',false)}{head('skill','Category',false)}{head('paidDays','Paid days')}
        {head('basicDays','Basic days (max 26)')}{head('extraDays','Days above 26')}{head('slipBasic','Basic (payslip)')}{head('basic','Basic')}{head('otherAllowance','Other allowance')}
        {head('otherEarnings','Other earnings (payslip)')}{head('gross','Gross (payslip)')}{head('net','Net pay (payslip)')}</tr></thead>
      <tbody>{sorted.map(p=><tr key={p.number||p.code} className={p.problems.length?'lpc-problem':undefined}>
        <td><button type="button" className="lpc-link" onClick={()=>onOpen(p)}>{p.code}</button></td><td>{p.name}</td><td>{p.designation||'—'}</td><td>{p.skill||'—'}</td>
        <td className="n">{p.paidDays}</td><td className="n">{p.basicDays}</td><td className="n">{p.extraDays||'—'}</td><td className="n">{rupees(p.slipBasic)}</td>
        <td className="n">{rupees(p.basic)}</td><td className="n">{p.otherAllowance?rupees(p.otherAllowance):'—'}</td><td className="n">{rupees(p.otherEarnings)}</td>
        <td className="n">{rupees(p.gross)}</td><td className="n">{rupees(p.net)}</td></tr>)}</tbody>
      {people.length>0&&<tfoot><tr><td>Total</td><td colSpan={6}/><td className="n">{rupees(total.slipBasic)}</td><td className="n">{rupees(total.basic)}</td><td className="n">{rupees(total.otherAllowance)}</td>
        <td className="n">{rupees(total.otherEarnings)}</td><td className="n">{rupees(total.gross)}</td><td className="n">{rupees(total.net)}</td></tr></tfoot>}
    </table></div>
    {people.length===0&&<p className="lpc-empty">No HPC payslip of this site is finalized for {monthLabel(month)} in Payroll Processing.</p>}
  </>;
}

function LpcList({people,list,label,month,onOpen}:{people:Person[];list:string;label:string;month:string;onOpen:(p:Person)=>void}){
  const valueOf=(p:Person,key:string)=>key==='employee'?p.code:(p as unknown as Record<string,unknown>)[key];
  const {sorted,sort,onSort}=useTableSort(people,valueOf);
  const total=useMemo(()=>{const sum=(k:keyof Person)=>people.reduce((a,p)=>a+(Number(p[k])||0),0);
    return {gross:sum('gross'),lpcDays:sum('lpcDays'),basic:sum('basic'),incentive:sum('incentive'),epf:sum('epf'),slipPf:sum('slipPf'),net:sum('net')};},[people]);
  const withProblems=people.filter(p=>p.problems.length);
  const head=(key:string,text:string,numeric=true)=><SortableHeader key={key} label={text} sortKey={key} sort={sort} onSort={onSort} scope="col" className={numeric?'n':undefined}/>;
  return <>
    <div className="lpc-kpis">
      <div><small>Gross (payslips)</small><b>{rupees(total.gross)}</b></div>
      <div><small>A-Basic</small><b>{rupees(total.basic)}</b></div>
      <div><small>B-Other allowance</small><b>{rupees(total.incentive)}</b></div>
      <div><small>EPF on A-Basic</small><b>{rupees(total.epf)}</b></div>
    </div>
    {withProblems.length>0&&<p className="lpc-warn">{withProblems.length} line{withProblems.length>1?'s':''} to check: {withProblems.slice(0,6).map(p=>`${p.code} (${p.problems.join('; ')})`).join(' · ')}{withProblems.length>6?' …':''}</p>}
    <div className="table-scroll"><table className="lpc-table" data-smart-print-list={list} aria-label={label}>
      <thead><tr>{head('employee','Employee',false)}{head('name','Name',false)}{head('designation','Designation',false)}{head('scheme','Scheme',false)}{head('skill','Category',false)}{head('rate','Wage rate')}
        {head('paidDays','Paid days')}{head('gross','Gross (payslip)')}{head('unitDays','Gross ÷ rate')}{head('lpcDays','LPC days')}{head('basic','A-Basic')}{head('incentive','B-Other allowance')}{head('epf','EPF on A-Basic')}{head('slipPf','PF (payslip)')}{head('net','Net pay (payslip)')}</tr></thead>
      <tbody>{sorted.map(p=><tr key={p.number||p.code} className={p.problems.length?'lpc-problem':undefined}>
        <td><button type="button" className="lpc-link" onClick={()=>onOpen(p)}>{p.code}</button></td><td>{p.name}</td><td>{p.designation||'—'}</td><td>{p.scheme}</td><td>{p.skill||'—'}</td>
        <td className="n">{p.rate?rupees(p.rate):'—'}</td><td className="n">{p.paidDays}</td><td className="n">{rupees(p.gross)}</td>
        <td className="n">{p.unitDays??'—'}</td><td className="n">{p.lpcDays??'—'}</td><td className="n">{rupees(p.basic)}</td><td className="n">{rupees(p.incentive)}</td>
        <td className="n">{rupees(p.epf)}{p.pfFixed?' *':''}</td><td className="n">{rupees(p.slipPf)}</td><td className="n">{rupees(p.net)}</td></tr>)}</tbody>
      {people.length>0&&<tfoot><tr><td>Total</td><td colSpan={6}/><td className="n">{rupees(total.gross)}</td><td/><td className="n">{total.lpcDays}</td>
        <td className="n">{rupees(total.basic)}</td><td className="n">{rupees(total.incentive)}</td><td className="n">{rupees(total.epf)}</td><td className="n">{rupees(total.slipPf)}</td><td className="n">{rupees(total.net)}</td></tr></tfoot>}
    </table></div>
    {people.length===0&&<p className="lpc-empty">No {label} payslip of this site is finalized for {monthLabel(month)} in Payroll Processing.</p>}
  </>;
}

export default function LpcSalary({grant}:{grant:string}){
  const [sites,setSites]=useState<Site[]>([]);
  const [site,setSite]=useState('');
  const [month,setMonth]=useState(lastMonth);
  const [data,setData]=useState<Result|null>(null);
  const [tab,setTab]=useState<Tab>('convFix');
  const [open,setOpen]=useState<Person|HpcPerson|null>(null);
  const [loading,setLoading]=useState(false);
  const [error,setError]=useState('');

  useEffect(()=>{let live=true;api<Site[]>(grant,'payroll?sites=1').then(rows=>{if(!live)return;const list=siteOptions(rows);setSites(list);if(list.length===1)setSite(list[0].id);}).catch(e=>live&&setError(e.message));return()=>{live=false;};},[grant]);
  const load=async()=>{
    if(!site||!month)return;
    setLoading(true);setError('');
    try{setData(await api<Result>(grant,`lpc-salary?site=${encodeURIComponent(site)}&month=${month}`));}
    catch(e){setData(null);setError((e as Error).message);}
    finally{setLoading(false);}
  };
  useEffect(()=>{void load();// eslint-disable-next-line react-hooks/exhaustive-deps
  },[site,month]);

  const summary=data?[`${data.nonHpc.length} Non-HPC`,`${data.hpc.length} HPC`,siteDisplayName(data.site),monthLabel(data.month)].join(' · ')
    +(data.others.open?` · ${data.others.open} not finalized yet`:'')+(data.others.notSet?` · ${data.others.notSet} with no salary type`:''):'';

  return <section className="shift-master lpc" aria-labelledby="lpc-title">
    <div className="shift-title"><span className="shift-icon"><FileSpreadsheet/></span><div><small>PAYROLL MANAGEMENT</small><h1 id="lpc-title">LPC Salary</h1>
      <p>Convert Non-HPC / HPC → LPC: one click turns the salary sheet saved in Pulse-II Salary Processing into the LPC salary and its conversion slips. The other two lists read the payslips finalized in HR Pulse's Payroll Processing. Non-HPC: gross ÷ the category's wage rate; the whole days (at most 26) × rate are A-Basic, the rest is B-Other allowance, EPF on A-Basic. HPC: basic days at most 26, the days above 26 go from the basic to Other allowance. The payslips, gross and net are not changed.</p></div></div>
    <div className="shift-site">
      <label>Site<select value={site} onChange={e=>setSite(e.target.value)}><option value="">Choose a site</option>{sites.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
      <label>Month<input type="month" value={month} onChange={e=>{if(e.target.value)setMonth(e.target.value);}}/></label>
      <button type="button" className="shift-refresh" aria-label="Read again" disabled={loading||!site} onClick={()=>void load()}><RefreshCw/></button>
      <span>{loading?'Loading…':data?summary:site?'':'Choose a site.'}</span>
    </div>
    {error&&!tab.startsWith('conv')&&<p className="error" role="alert">{error}</p>}
    <div className="lpc-tabs" role="tablist" aria-label="LPC Salary">
      {([['convFix','Convert Non-HPC → LPC'],['convHpc','Convert HPC → LPC'],['nonHpc',`Non-HPC LPC (${data?.nonHpc.length??0})`],['hpc',`HPC LPC (${data?.hpc.length??0})`],['rates','Wage rates']] as const).map(([id,name])=>
        <button key={id} type="button" role="tab" aria-selected={tab===id} onClick={()=>setTab(id)}>{name}</button>)}
    </div>
    {tab==='convFix'&&<LpcConvert key="FIX" grant={grant} site={site} month={month} scheme="FIX"/>}
    {tab==='convHpc'&&<LpcConvert key="HPC" grant={grant} site={site} month={month} scheme="HPC"/>}
    {data&&<>
      {tab==='nonHpc'&&<LpcList key="nonHpc" people={data.nonHpc} list="lpc-salary-non-hpc" label="Non-HPC" month={data.month} onOpen={setOpen}/>}
      {tab==='hpc'&&<HpcList people={data.hpc} month={data.month} onOpen={setOpen}/>}
      {tab==='nonHpc'&&<p className="lpc-note">* EPF fixed at ₹3,000 once A-Basic is above ₹25,000. EPF on A-Basic is shown beside the PF of the payslip; gross, PF and net are as on the finalized payslip and are not changed. Click an Employee ID for the LPC sheet.</p>}
      {tab==='hpc'&&<p className="lpc-note">Basic days are the paid days, at most 26. When the paid days are 26 + x, the payslip's basic is split by days: Basic for 26 days, Other allowance for the x days. Every other earning and deduction, gross and net are as on the finalized payslip. Click an Employee ID for the sheet.</p>}
      {tab==='rates'&&<div className="table-scroll"><table className="lpc-table">
        <thead><tr><th scope="col">Skill category</th><th scope="col" className="n">Wage rate a day</th><th scope="col">From</th><th scope="col" className="n">Non-HPC people here</th></tr></thead>
        <tbody>{Object.entries(data.rates.rates).map(([k,v])=><tr key={k}><td>{k} · {SKILL_NAME[k]}</td><td className="n">{rupees(v)}</td><td>{data.rates.from.split('-').reverse().join('-')}</td><td className="n">{data.nonHpc.filter(p=>p.skill===k).length}</td></tr>)}</tbody>
      </table><p className="lpc-note">For the Non-HPC LPC. The site's GOVBASIC in Other Masters › Salary Head Master for the category on the 1st of the month comes before this table (shown per person in the LPC sheet).</p></div>}
    </>}
    {open&&<div className="lpc-overlay" role="dialog" aria-modal="true" aria-labelledby="lpc-sheet-title" onClick={e=>{if(e.target===e.currentTarget)setOpen(null);}}>
      <div className="lpc-sheet">
        <button type="button" className="lpc-close" aria-label="Close" onClick={()=>setOpen(null)}><X/></button>
        <h2 id="lpc-sheet-title">{open.name} ({open.code})</h2>
        <p>{data&&siteDisplayName(data.site)} · {data&&monthLabel(data.month)} · {open.designation||'—'} · {open.scheme}{open.skill?` · category ${open.skill}`:''}{'rateFrom' in open&&open.rateFrom?` · rate: ${open.rateFrom}`:''}</p>
        {open.problems.length>0&&<p className="lpc-warn">{open.problems.join('; ')}</p>}
        <table className="lpc-table"><thead><tr><th scope="col">SN</th><th scope="col">Salary head</th><th scope="col" className="n">Value for the month</th></tr></thead>
          <tbody>{open.heads.map(h=><tr key={h.sn} className={['LPC DAYS','A-BASIC','B-OTHER ALLOWANCE','EPF (on A-Basic)','BASIC','OTHER ALLOWANCE'].includes(h.head)?'lpc-key':undefined}>
            <td>{h.sn}</td><td>{h.head}</td><td className="n">{typeof h.value==='number'&&MONEY.test(h.head)?rupees(h.value):h.value===''?'—':String(h.value)}</td></tr>)}</tbody></table>
      </div>
    </div>}
  </section>;
}

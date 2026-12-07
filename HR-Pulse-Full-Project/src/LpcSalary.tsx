import {useEffect,useMemo,useState} from 'react';
import {FileSpreadsheet,RefreshCw,X} from 'lucide-react';
import {api} from './api';
import {SortableHeader,useTableSort} from './sorting/SortableHeader';
import './shift-master.css';
import './lpc-salary.css';

/* Payroll Management › LPC Salary (owner, 6 Dec 2026, after the clickable preview "LPC Salary Preview"): the locked Final
   Report of a site and month (Attendance Roster) and the LPC split of each Non-HPC / Site Staff person on it. The server
   (server/lpc-salary.mjs, rule in lpc-rule.mjs) works every figure out; this page only shows them. Read only. */
type Head={sn:number;head:string;value:number|string};
type Person={number:string;code:string;name:string;designation:string;scheme:string;skill:string;rateFrom:string;days:string[];counts:Record<string,number>;
  paidDays:number;payableDays:number;monthDays:number;fixedSalary:number;rate:number;earning:number;unitDays:number|null;lpcDays:number|null;basic:number;incentive:number;
  pfWage:number;pfFixed:boolean;epf:number;phWorked:number;phExGratia:number;heads:Head[];problems:string[]};
type Result={site:string;month:string;monthDays:number;people:Person[];others:{hpc:number;notSet:number};rates:{from:string;rates:Record<string,number>};lpcDaysMax:number};
type Site={id:string;name:string};

const rupees=(n:number)=>'₹'+Math.round(n).toLocaleString('en-IN');
const lastMonth=()=>{const d=new Date();d.setDate(1);d.setMonth(d.getMonth()-1);return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0');};
const monthLabel=(m:string)=>new Date(m+'-01T00:00:00').toLocaleDateString('en-IN',{month:'long',year:'numeric'});
const TONE:Record<string,string>={P:'p','P*':'p',C:'p',HD:'hd',HC:'hd',PL:'leave',CO:'leave',OD:'leave',PH:'off',WO:'off',VTC:'off',A:'a',MP:'a',L:'a'};
const COUNT_COLUMNS:[string,string][]=[['present','P'],['half','HD'],['wo','WO'],['ph','PH'],['leave','PL / C-off'],['od','OD'],['unpaidLeave','L'],['absent','A']];
const SKILL_NAME:Record<string,string>={A:'Unskilled',B:'Semi-skilled',C:'Skilled',D:'Highly skilled'};

export default function LpcSalary({grant}:{grant:string}){
  const [sites,setSites]=useState<Site[]>([]);
  const [site,setSite]=useState('');
  const [month,setMonth]=useState(lastMonth);
  const [data,setData]=useState<Result|null>(null);
  const [tab,setTab]=useState<'roster'|'lpc'|'rates'>('lpc');
  const [open,setOpen]=useState<Person|null>(null);
  const [loading,setLoading]=useState(false);
  const [error,setError]=useState('');

  useEffect(()=>{let live=true;api<Site[]>(grant,'payroll?sites=1').then(list=>{if(!live)return;setSites(list);if(list.length===1)setSite(list[0].id);}).catch(e=>live&&setError(e.message));return()=>{live=false;};},[grant]);
  const load=async()=>{
    if(!site||!month)return;
    setLoading(true);setError('');
    try{setData(await api<Result>(grant,`lpc-salary?site=${encodeURIComponent(site)}&month=${month}`));}
    catch(e){setData(null);setError((e as Error).message);}
    finally{setLoading(false);}
  };
  useEffect(()=>{void load();// eslint-disable-next-line react-hooks/exhaustive-deps
  },[site,month]);

  const people=data?.people??[];
  const valueOf=(p:Person,key:string)=>key==='employee'?p.code:(p as unknown as Record<string,unknown>)[key];
  const {sorted,sort,onSort}=useTableSort(people,valueOf);
  const total=useMemo(()=>{const sum=(k:keyof Person)=>people.reduce((a,p)=>a+(Number(p[k])||0),0);
    return {fixedSalary:sum('fixedSalary'),earning:sum('earning'),lpcDays:sum('lpcDays'),basic:sum('basic'),incentive:sum('incentive'),epf:sum('epf'),phExGratia:sum('phExGratia')};},[people]);
  const withProblems=people.filter(p=>p.problems.length);
  const head=(key:string,label:string,numeric=true)=><SortableHeader key={key} label={label} sortKey={key} sort={sort} onSort={onSort} scope="col" className={numeric?'n':undefined}/>;

  return <section className="shift-master lpc" aria-labelledby="lpc-title">
    <div className="shift-title"><span className="shift-icon"><FileSpreadsheet/></span><div><small>PAYROLL MANAGEMENT</small><h1 id="lpc-title">LPC Salary</h1>
      <p>Non-HPC and Site Staff, from the locked Final Report. LPC days = earned salary ÷ the category's wage rate, whole days, at most 26 (paid days, at most 26, when the salary a day is at or above the rate). Earned basic = LPC days × wage rate; the rest is Performance incentive (ex-gratia). EPF on the earned basic. Gross does not change.</p></div></div>
    <div className="shift-site">
      <label>Site<select value={site} onChange={e=>setSite(e.target.value)}><option value="">Choose a site</option>{sites.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
      <label>Month<input type="month" value={month} onChange={e=>{if(e.target.value)setMonth(e.target.value);}}/></label>
      <button type="button" className="shift-refresh" aria-label="Read again" disabled={loading||!site} onClick={()=>void load()}><RefreshCw/></button>
      <span>{loading?'Loading…':data?`${people.length} Non-HPC / Site Staff · ${data.site} · ${monthLabel(data.month)}${data.others.hpc||data.others.notSet?` · not in LPC: ${data.others.hpc} HPC, ${data.others.notSet} with no salary scheme`:''}`:site?'':'Choose a site.'}</span>
    </div>
    {error&&<p className="error" role="alert">{error}</p>}
    {data&&<>
      <div className="lpc-tabs" role="tablist" aria-label="LPC Salary">
        {([['roster','Attendance Roster'],['lpc','LPC Salary'],['rates','Wage rates']] as const).map(([id,name])=>
          <button key={id} type="button" role="tab" aria-selected={tab===id} onClick={()=>setTab(id)}>{name}</button>)}
      </div>
      {tab==='lpc'&&<>
        <div className="lpc-kpis">
          <div><small>Earned salary</small><b>{rupees(total.earning)}</b></div>
          <div><small>Earned basic (LPC)</small><b>{rupees(total.basic)}</b></div>
          <div><small>Performance incentive</small><b>{rupees(total.incentive)}</b></div>
          <div><small>EPF</small><b>{rupees(total.epf)}</b></div>
        </div>
        {withProblems.length>0&&<p className="lpc-warn">{withProblems.length} line{withProblems.length>1?'s':''} to check: {withProblems.slice(0,6).map(p=>`${p.code} (${p.problems.join('; ')})`).join(' · ')}{withProblems.length>6?' …':''}</p>}
        <div className="table-scroll"><table className="lpc-table" data-smart-print-list="lpc-salary">
          <thead><tr>{head('employee','Employee',false)}{head('name','Name',false)}{head('scheme','Scheme',false)}{head('skill','Category',false)}{head('rate','Wage rate')}{head('fixedSalary','Monthly salary')}{head('payableDays','Paid days')}
            {head('earning','Earned salary')}{head('unitDays','Salary ÷ rate')}{head('lpcDays','LPC days')}{head('basic','Earned basic')}{head('incentive','Performance incentive')}{head('epf','EPF')}{head('phExGratia','PH ex-gratia')}</tr></thead>
          <tbody>{sorted.map(p=><tr key={p.number} className={p.problems.length?'lpc-problem':undefined}>
            <td><button type="button" className="lpc-link" onClick={()=>setOpen(p)}>{p.code}</button></td><td>{p.name}</td><td>{p.scheme}</td><td>{p.skill||'—'}</td>
            <td className="n">{p.rate?rupees(p.rate):'—'}</td><td className="n">{rupees(p.fixedSalary)}</td><td className="n">{p.payableDays}</td><td className="n">{rupees(p.earning)}</td>
            <td className="n">{p.unitDays??'—'}</td><td className="n">{p.lpcDays??'—'}</td><td className="n">{rupees(p.basic)}</td><td className="n">{rupees(p.incentive)}</td>
            <td className="n">{rupees(p.epf)}{p.pfFixed?' *':''}</td><td className="n">{p.phExGratia?rupees(p.phExGratia):'—'}</td></tr>)}</tbody>
          {people.length>0&&<tfoot><tr><td>Total</td><td colSpan={4}/><td className="n">{rupees(total.fixedSalary)}</td><td/><td className="n">{rupees(total.earning)}</td><td/><td className="n">{total.lpcDays}</td>
            <td className="n">{rupees(total.basic)}</td><td className="n">{rupees(total.incentive)}</td><td className="n">{rupees(total.epf)}</td><td className="n">{rupees(total.phExGratia)}</td></tr></tfoot>}
        </table></div>
        {people.length===0&&<p className="lpc-empty">No Non-HPC or Site Staff person of this site has a locked Final Report line in {monthLabel(data.month)}.</p>}
        <p className="lpc-note">* EPF fixed at ₹3,000 once the earned basic is above ₹25,000. PH ex-gratia: the second day of a public holiday worked (Non-HPC), paid at the salary a day, outside the LPC split. Click an Employee ID for the LPC sheet.</p>
      </>}
      {tab==='roster'&&<>
        <div className="table-scroll"><table className="lpc-roster" data-smart-print-list="lpc-roster">
          <thead><tr><th scope="col" className="lpc-stick">Employee</th>{Array.from({length:data.monthDays},(_,i)=><th key={i} scope="col" className="lpc-day">{i+1}</th>)}
            {COUNT_COLUMNS.map(([,l])=><th key={l} scope="col" className="n">{l}</th>)}<th scope="col" className="n">Paid days</th><th scope="col" className="n">Not locked</th></tr></thead>
          <tbody>{people.map(p=><tr key={p.number}><td className="lpc-stick"><button type="button" className="lpc-link" onClick={()=>setOpen(p)}>{p.code}</button> {p.name}</td>
            {p.days.map((c,i)=><td key={i} className={'lpc-day '+(c?TONE[c]||'check':'none')}>{c||'–'}</td>)}
            {COUNT_COLUMNS.map(([k])=><td key={k} className="n">{p.counts[k]||0}</td>)}<td className="n"><b>{p.paidDays}</b></td><td className="n">{p.counts.notLocked||0}</td></tr>)}</tbody>
        </table></div>
        <p className="lpc-note">From Rectification › Final Report as locked. A day not locked shows “–” and is not paid. Paid days follow the scheme: Non-HPC takes the public holiday rule (a PH worked is 2 days, the second one ex-gratia here); Site Staff gets no PH.</p>
      </>}
      {tab==='rates'&&<div className="table-scroll"><table className="lpc-table">
        <thead><tr><th scope="col">Skill category</th><th scope="col" className="n">Wage rate a day</th><th scope="col">From</th><th scope="col" className="n">People here</th></tr></thead>
        <tbody>{Object.entries(data.rates.rates).map(([k,v])=><tr key={k}><td>{k} · {SKILL_NAME[k]}</td><td className="n">{rupees(v)}</td><td>{data.rates.from.split('-').reverse().join('-')}</td><td className="n">{people.filter(p=>p.skill===k).length}</td></tr>)}</tbody>
      </table><p className="lpc-note">The site's GOVBASIC in Other Masters › Salary Head Master, when it has one for the category on the 1st of the month, comes before this table (shown per person in the LPC sheet).</p></div>}
    </>}
    {open&&<div className="lpc-overlay" role="dialog" aria-modal="true" aria-labelledby="lpc-sheet-title" onClick={e=>{if(e.target===e.currentTarget)setOpen(null);}}>
      <div className="lpc-sheet">
        <button type="button" className="lpc-close" aria-label="Close" onClick={()=>setOpen(null)}><X/></button>
        <h2 id="lpc-sheet-title">{open.name} ({open.code})</h2>
        <p>{data?.site} · {data&&monthLabel(data.month)} · {open.designation||'—'} · {open.scheme}{open.skill?` · category ${open.skill}`:''}{open.rateFrom?` · rate: ${open.rateFrom}`:''}</p>
        {open.problems.length>0&&<p className="lpc-warn">{open.problems.join('; ')}</p>}
        <table className="lpc-table"><thead><tr><th scope="col">SN</th><th scope="col">Salary head</th><th scope="col" className="n">Value for the month</th></tr></thead>
          <tbody>{open.heads.map(h=><tr key={h.sn} className={['LPC DAYS','EARNED BASIC','PERFORMANCE INCENTIVE'].includes(h.head)?'lpc-key':undefined}>
            <td>{h.sn}</td><td>{h.head}</td><td className="n">{typeof h.value==='number'&&/BASIC|INCENTIVE|EARNING|EPF|EX-GRATIA|GOVBASIC|EARNEDBASICACT/.test(h.head)?rupees(h.value):h.value===''?'—':String(h.value)}</td></tr>)}</tbody></table>
      </div>
    </div>}
  </section>;
}

import {useEffect,useMemo,useState} from 'react';
import {api} from './api';
import {PT_STATES} from './salaryCalc';
import {estimateStatutory,type StatutoryAmounts} from './statutoryEstimate';
import PayslipPreview from './PayslipPreview';

/* Finalize payslips of an approved muster (owner, 29 Nov 2026, "Estimate, review, finalize"): every employee whose paid days
   came from the muster and whose payslip is open. "Fill estimated deductions" fills PF / ESIC / PT / TDS from the Salary
   Scheme master; HR checks or edits each line, then one save finalizes the ticked payslips with exactly those amounts.
   Rules: musterPayslips / finalizeMuster in server/payroll.mjs. */
type Open={employeeId:string;code:string;name:string;designation:string;bank:{name?:string;accountNo?:string;ifsc?:string;branch?:string};version:number;structureMonth:string;structure:Record<string,number>;
 preview:{paidDays:number;days:number;gross:number;earnings:Record<string,number>;deductions:Record<string,number>};statutory:Record<keyof StatutoryAmounts,number|null>;reviewed:boolean};
type Done={employeeId:string;code:string;name:string;net?:number;reason?:string};
type Data={site:string;month:string;open:Open[];finalized:Done[]};
type Line={pf:string;esic:string;pt:string;tds:string;on:boolean};
const KEYS:(keyof StatutoryAmounts)[]=['pf','esic','pt','tds'];
const LABEL:Record<keyof StatutoryAmounts,string>={pf:'PF',esic:'ESIC',pt:'PT',tds:'TDS'};
const money=(n:number)=>n.toLocaleString('en-IN',{style:'currency',currency:'INR'});
const amount=(v:string)=>v.trim()===''?NaN:Number(v);
const valid=(v:string)=>{const n=amount(v);return Number.isFinite(n)&&n>=0&&Math.abs(n*100-Math.round(n*100))<1e-6;};

export default function MusterFinalize({grant,siteId,month}:{grant:string;siteId:string;month:string}){
 const [data,setData]=useState<Data|null>(null),[lines,setLines]=useState<Record<string,Line>>({}),[error,setError]=useState(''),[busy,setBusy]=useState(false),[tick,setTick]=useState(0);
 const [state,setState]=useState(''),[scheme,setScheme]=useState<'STD'|'STDW'>('STD'),[result,setResult]=useState<{finalized:Done[];held:Done[];notice?:string}|null>(null),[previewing,setPreviewing]=useState('');
 useEffect(()=>{
  let live=true;setData(null);setError('');
  api<Data>(grant,'payroll?'+new URLSearchParams({finalize:'1',site:siteId,month})).then(r=>{if(!live)return;setData(r);
   setLines(Object.fromEntries(r.open.map(o=>[o.employeeId,{...Object.fromEntries(KEYS.map(k=>[k,o.reviewed&&o.statutory[k]!==null?String(o.statutory[k]):''])) as Omit<Line,'on'>,on:true}])));})
   .catch(e=>{if(live)setError((e as Error).message);});
  return()=>{live=false;};
 },[grant,siteId,month,tick]);
 const set=(id:string,patch:Partial<Line>)=>setLines(old=>({...old,[id]:{...old[id],...patch}}));
 function fill(){
  if(!data)return;
  setLines(old=>Object.fromEntries(data.open.map(o=>{const e=estimateStatutory(o.preview,o.structure,month,state,scheme);
   return [o.employeeId,{...old[o.employeeId],...Object.fromEntries(KEYS.map(k=>[k,String(e[k])]))}];})));
 }
 const net=(o:Open,l:Line)=>o.preview.gross-(o.preview.deductions.deduction||0)-KEYS.reduce((t,k)=>t+(amount(l[k])||0),0);
 const chosen=useMemo(()=>(data?.open||[]).filter(o=>lines[o.employeeId]?.on),[data,lines]);
 const missing=chosen.filter(o=>KEYS.some(k=>!valid(lines[o.employeeId][k]))).length;
 const negative=chosen.filter(o=>net(o,lines[o.employeeId])<0).length;
 async function finalize(){
  if(!chosen.length||missing||negative)return;
  if(!window.confirm(`Finalize ${chosen.length} payslip${chosen.length===1?'':'s'} of ${data!.site} for ${month} with these deductions? Finalized payslips cannot be changed.`))return;
  setBusy(true);setError('');setResult(null);
  try{
   const out=await api<{finalized:Done[];held:Done[];notice?:string}>(grant,'payroll','POST',{action:'finalize-muster',site:siteId,month,
    lines:chosen.map(o=>({employeeId:o.employeeId,version:o.version,...Object.fromEntries(KEYS.map(k=>[k,amount(lines[o.employeeId][k])]))}))});
   setResult(out);setPreviewing('');setTick(t=>t+1);
  }catch(e){setError((e as Error).message);}finally{setBusy(false);}
 }
 return <div className="muster-finalize" aria-label="Finalize payslips">
  <h4>Finalize payslips{data?` · ${data.site} · ${month}`:''}</h4>
  {error&&<p className="error" role="alert">{error}</p>}
  {result&&<div role="status"><p className="attendance-success">{result.finalized.length} payslip{result.finalized.length===1?'':'s'} finalized{result.held.length?`, ${result.held.length} held`:''}.{result.notice?' '+result.notice:''}</p>
   {result.held.length>0&&<ul>{result.held.map(h=><li key={h.employeeId}>{h.code} {h.name}: {h.reason}</li>)}</ul>}</div>}
  {!data?!error&&<p role="status">Loading payslips…</p>:<>
   {data.finalized.length>0&&<p>{data.finalized.length} already finalized.</p>}
   {!data.open.length?<p>No open payslip from this muster.</p>:<>
    <p>Fill the estimated deductions from the Salary Scheme master, then check every line: eligibility, the PT state and year-to-date tax. Finalize uses exactly the amounts in the table.</p>
    <div className="record-form">
     <label>PT state<select value={state} onChange={e=>setState(e.target.value)}><option value="">Select state</option>{PT_STATES.map(s=><option key={s}>{s}</option>)}</select></label>
     <label>Standard scheme<select value={scheme} onChange={e=>setScheme(e.target.value as 'STD'|'STDW')}><option value="STD">Standard Salary</option><option value="STDW">Standard Salary (Women)</option></select></label>
     <button type="button" disabled={!state||busy} onClick={fill}>Fill estimated deductions</button>
    </div>
    <div className="table-scroll"><table aria-label="Payslips to finalize"><thead><tr><th><input type="checkbox" aria-label="Choose all" checked={chosen.length===data.open.length} onChange={e=>setLines(old=>Object.fromEntries(Object.entries(old).map(([id,l])=>[id,{...l,on:e.target.checked}])))}/></th>
     <th>Employee ID</th><th>Name</th><th>Paid days</th><th>Gross</th>{KEYS.map(k=><th key={k}>{LABEL[k]} (₹)</th>)}<th>Net pay</th><th></th></tr></thead>
     <tbody>{data.open.map(o=>{const l=lines[o.employeeId];if(!l)return null;const n=net(o,l);return <tr key={o.employeeId}>
      <td><input type="checkbox" aria-label={`Finalize ${o.name}`} checked={l.on} onChange={e=>set(o.employeeId,{on:e.target.checked})}/></td>
      <td>{o.code}</td><td>{o.name}</td><td>{o.preview.paidDays} / {o.preview.days}</td><td>{money(o.preview.gross)}</td>
      {KEYS.map(k=><td key={k}><input type="number" min="0" step="0.01" aria-label={`${LABEL[k]} of ${o.name}`} value={l[k]} aria-invalid={l.on&&!valid(l[k])} onChange={e=>set(o.employeeId,{[k]:e.target.value})}/></td>)}
      <td className={n<0?'error':undefined}>{money(n)}</td>
      <td><button type="button" aria-pressed={previewing===o.employeeId} onClick={()=>setPreviewing(previewing===o.employeeId?'':o.employeeId)}>Preview</button></td></tr>;})}</tbody></table></div>
    {(()=>{const o=data.open.find(x=>x.employeeId===previewing),l=o&&lines[o.employeeId];if(!o||!l)return null;
     const typed=(k:keyof StatutoryAmounts)=>valid(l[k])?amount(l[k]):null;
     return <PayslipPreview key={o.employeeId} onClose={()=>setPreviewing('')} slip={{name:o.name,code:o.code,site:data.site,month,structureMonth:o.structureMonth,designation:o.designation,bank:o.bank,
      paidDays:o.preview.paidDays,days:o.preview.days,earnings:o.preview.earnings,gross:o.preview.gross,
      deductions:{deduction:o.preview.deductions.deduction||0,pf:typed('pf'),esic:typed('esic'),pt:typed('pt'),tds:typed('tds')}}}/>;})()}
    {missing>0&&<p className="error">{missing} chosen line{missing===1?' has':'s have'} a missing deduction. Fill or untick them.</p>}
    {negative>0&&<p className="error">{negative} chosen line{negative===1?' has':'s have'} deductions above earnings.</p>}
    <div className="form-actions"><button type="button" className="primary" disabled={busy||!chosen.length||missing>0||negative>0} onClick={()=>void finalize()}>{busy?'Finalizing…':`Finalize ${chosen.length} payslip${chosen.length===1?'':'s'}`}</button></div>
   </>}
  </>}
 </div>;
}

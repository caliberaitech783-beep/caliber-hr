import {useEffect,useState} from 'react';
import {api,downloadBlob} from './api';
import {downloadExcel} from './excelFiles';
import MusterFinalize from './MusterFinalize';

/* Payroll Processing › Salary from approved muster (owner, 29 Nov 2026): once Site HR and Regional HR approve a site's
   final muster, its paid days become every person's payroll for the month. People without a salary structure, or not
   in Payroll, are held with the reason; generating again picks them up. Rules: generateFromMuster in server/payroll.mjs. */
type Muster={siteId:string;site:string;month:string;status:string;submittedBy:string;siteHrBy:string;rhrBy:string;approvedAt:string|null;people:number;
 generatedBy:string;generatedAt:string|null;generated:{generated:number;unchanged:number;held:number;finalized:number}|null};
type Line={code:string;name:string;paidDays:number;reason?:string};
type Result={site:string;month:string;generate:Line[];unchanged:Line[];held:Line[];finalized:Line[]};
const STATUS:Record<string,string>={SITE_HR:'Waiting for Site HR',RHR:'Waiting for Regional HR',APPROVED:'Approved',REJECTED:'Rejected'};

export default function MusterSalary({grant}:{grant:string}){
 const [month,setMonth]=useState(()=>{const d=new Date(Date.now()+330*60_000);d.setUTCDate(0);return d.toISOString().slice(0,7);});
 const [musters,setMusters]=useState<Muster[]|null>(null),[busy,setBusy]=useState(''),[error,setError]=useState(''),[result,setResult]=useState<Result|null>(null),[tick,setTick]=useState(0),[finalizing,setFinalizing]=useState('');
 useEffect(()=>{
  if(!/^\d{4}-\d{2}$/.test(month))return;
  let live=true;setMusters(null);setError('');
  api<Muster[]>(grant,'payroll?'+new URLSearchParams({musters:'1',month})).then(r=>{if(live)setMusters(r);}).catch(e=>{if(live){setMusters([]);setError((e as Error).message);}});
  return()=>{live=false;};
 },[grant,month,tick]);
 async function generate(m:Muster){
  if(!window.confirm(`Generate salary of ${m.site} for ${m.month} from the approved muster (${m.people} employees)?`))return;
  setBusy(m.siteId);setError('');setResult(null);
  try{setResult(await api<Result>(grant,'payroll','POST',{action:'muster',site:m.siteId,month:m.month}));setTick(t=>t+1);}
  catch(e){setError((e as Error).message);}finally{setBusy('');}
 }
 /* One PDF, one page per finalized payslip of the muster (payslips route in server/payroll.mjs). */
 async function download(m:Muster){
  setBusy('pdf:'+m.siteId);setError('');
  try{
   const out=await api<{fileName:string;pdfBase64:string}>(grant,'payroll?'+new URLSearchParams({payslips:'1',site:m.siteId,month:m.month}),'GET',undefined,120_000);
   const bytes=Uint8Array.from(atob(out.pdfBase64),c=>c.charCodeAt(0));
   downloadBlob(out.fileName,new Blob([bytes],{type:'application/pdf'}));
  }catch(e){setError((e as Error).message);}finally{setBusy('');}
 }
 /* One Excel row per finalized payslip, columns and rows as the server builds them (payslipsExcel route). */
 async function downloadSheet(m:Muster){
  setBusy('xlsx:'+m.siteId);setError('');
  try{
   const out=await api<{fileName:string;columns:string[];rows:Record<string,unknown>[]}>(grant,'payroll?'+new URLSearchParams({payslipsExcel:'1',site:m.siteId,month:m.month}),'GET',undefined,120_000);
   await downloadExcel(out.fileName,out.columns,out.rows);
  }catch(e){setError((e as Error).message);}finally{setBusy('');}
 }
 const table=(title:string,lines:Line[],reason=false)=>lines.length>0&&<><h4>{title} ({lines.length})</h4><div className="table-scroll"><table><thead><tr><th>Employee ID</th><th>Name</th><th>Paid days</th>{reason&&<th>Reason</th>}</tr></thead>
  <tbody>{lines.map(l=><tr key={l.code+l.name}><td>{l.code}</td><td>{l.name}</td><td>{l.paidDays}</td>{reason&&<td>{l.reason}</td>}</tr>)}</tbody></table></div></>;
 return <>
  <h3>Salary from approved muster</h3>
  <p>Salary is generated only after the site's final muster is approved by Site HR and then Regional HR (Attendance Management › Final Report). Paid days = present (half day ½) + leave / comp off + OD + PH + WO.</p>
  <div className="record-form"><label>Payroll month<input type="month" value={month} onChange={e=>{setMonth(e.target.value);setFinalizing('');}}/></label></div>
  {error&&<p className="error" role="alert">{error}</p>}
  {musters===null?<p role="status">Loading musters…</p>:!musters.length?<p>No site has submitted its final muster for {month}.</p>:
   <div className="table-scroll"><table aria-label="Final musters"><thead><tr><th>Site</th><th>Status</th><th>Employees</th><th>Approved by</th><th>Last generated</th><th></th></tr></thead>
    <tbody>{musters.map(m=><tr key={m.siteId}><td>{m.site}</td><td>{STATUS[m.status]||m.status}</td><td>{m.people}</td><td>{[m.siteHrBy,m.rhrBy].filter(Boolean).join(' → ')||'—'}</td>
     <td>{m.generated?`${m.generatedBy}: ${m.generated.generated} set, ${m.generated.held} held`:'—'}</td>
     <td>{m.status==='APPROVED'?<button type="button" className="primary" disabled={Boolean(busy)} onClick={()=>void generate(m)}>{busy===m.siteId?'Generating…':m.generated?'Generate again':'Generate salary'}</button>:'Not approved yet'}
      {m.status==='APPROVED'&&m.generated&&<button type="button" disabled={Boolean(busy)} aria-pressed={finalizing===m.siteId} onClick={()=>setFinalizing(finalizing===m.siteId?'':m.siteId)}>Finalize payslips</button>}
      {m.status==='APPROVED'&&m.generated&&<button type="button" disabled={Boolean(busy)} onClick={()=>void download(m)}>{busy==='pdf:'+m.siteId?'Preparing PDF…':'Download payslips (PDF)'}</button>}
      {m.status==='APPROVED'&&m.generated&&<button type="button" disabled={Boolean(busy)} onClick={()=>void downloadSheet(m)}>{busy==='xlsx:'+m.siteId?'Preparing Excel…':'Download payslips (Excel)'}</button>}</td></tr>)}</tbody></table></div>}
  {finalizing&&<MusterFinalize key={finalizing+month} grant={grant} siteId={finalizing} month={month}/>}
  {result&&<div role="status">
   <p className="attendance-success">{result.site} · {result.month}: paid days set for {result.generate.length}, unchanged {result.unchanged.length}, held {result.held.length}, already finalized {result.finalized.length}. Next: Finalize payslips reviews PF / ESIC / PT / TDS for all of them at once.</p>
   {table('Held',result.held,true)}{table('Paid days set',result.generate)}{table('Already finalized, not changed',result.finalized)}
  </div>}
 </>;
}

import {useCallback,useEffect,useMemo,useState,type ReactNode} from 'react';
import {RefreshCw} from 'lucide-react';
import {api,downloadBlob,type HRConfig} from './api';
import {downloadExcel} from './excelFiles';
import {SidePanel,dmy} from './MasterParts';
import SettingsRegisters from './SettingsRegisters';
import './compliance.css';
import {siteIdChoices} from './offeredSites';

/* Compliance & Statutory (owner, 15 Dec 2026: "build me the compliance for my HR with details step by step"; shown
   docs/Compliance-Preview.html and the Word note: "Yes, build it"). Every figure comes from server/compliance.mjs:
   the filings, licences, employee checks and registers. Nothing here pays or files on a government website. */
type Task={code:string;name:string;law:string;frequency:string;makes:string;registration:string;confirm:boolean;prepares:string;checks:string;sort:number};
type Reg={id:string;kind:string;number:string;title:string;siteIds:string[]};
type Summary={id:string;status:string;amount:number|null;expected:number|null;people:number|null;reference:string|null;paidOn:string|null;recordedBy:string|null;checkedBy:string|null;rejectReason:string|null;version:number};
type Line={key:string;setup?:boolean;note?:string;task:Task;registration:Reg|null;period:string;periodLabel:string;due?:string;status:string;steps?:number;of?:number;daysLate?:number;filing?:Summary|null};
type Overview={month:string;today:string;headOffice:boolean;payroll:boolean;rhr:boolean;sites:{id:string;name:string;code:string;coal:boolean}[];lines:Line[];
 tiles:{over:number;due:number;done:number;wait:number;setup:number;ending:number;gaps:number;overLicence:number};kinds:Record<string,string>;gratuity:{code:string;name:string;site:string;joined:string}[]};
type Props=HRConfig&{grant:string;notice:(message:string)=>void};

const TABS=[['ov','Overview'],['mo','Monthly filing'],['cl','Contract labour & Mines'],['rg','Registers'],['eg','Employee checks'],['li','Licences'],['yr','Quarterly & yearly'],['ev','Inspection file'],['ms','Compliance Master'],['old','Earlier records']] as const;
type Tab=typeof TABS[number][0];
const STATUS:Record<string,[string,string]>={done:['Done','done'],wait:['With Regional HR','wait'],over:['Overdue','over'],due:['Due','due'],na:['Not started','na'],setup:['Set up first','over']};
export const Status=({s}:{s:string})=>{const [label,cls]=STATUS[s]||[s,'na'];return <span className={'cp-pill '+cls}>{label}</span>;};
const Bar=({done,of}:{done:number;of:number})=><span className="cp-steps" aria-label={`${done} of ${of} steps done`}>{Array.from({length:of},(_,i)=><span key={i} className={i<done?'d':i===done?'c':''}/>)}</span>;
const rupees=(n:number|null|undefined)=>n==null?'—':'₹'+Math.round(n).toLocaleString('en-IN');
const lastMonth=()=>{const d=new Date(Date.now()+5.5*3600_000);d.setUTCDate(1);d.setUTCMonth(d.getUTCMonth()-1);return d.toISOString().slice(0,7);};
const monthName=(m:string)=>new Date(m+'-01T00:00:00Z').toLocaleDateString('en-IN',{month:'long',year:'numeric',timeZone:'UTC'});
const toBase64=(file:File)=>new Promise<string>((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(String(r.result).replace(/^data:[^,]*,/,''));r.onerror=()=>reject(new Error('The file could not be read.'));r.readAsDataURL(file);});
const fromBase64=(data:string,type:string)=>{const bytes=Uint8Array.from(atob(data),c=>c.charCodeAt(0));return new Blob([bytes],{type});};
const message=(e:unknown)=>e instanceof Error?e.message:String(e);

export default function Compliance(props:Props){
 const {grant}=props;
 const[tab,setTab]=useState<Tab>('ov'),[month,setMonth]=useState(lastMonth()),[data,setData]=useState<Overview|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false),[open,setOpen]=useState<Line|null>(null);
 const load=useCallback(async()=>{setBusy(true);setError('');try{const r=await api<Overview>(grant,`compliance?view=overview&month=${month}`);if(!Array.isArray(r?.lines)||!r.tiles)throw new Error('The compliance calendar could not be read. Press Refresh.');setData(r);}catch(e){setError(message(e));}finally{setBusy(false);}},[grant,month]);
 useEffect(()=>{void load();},[load]);
 const t=data?.tiles;
 const badge=(k:Tab)=>k==='ov'&&t?.over?t.over:k==='li'&&t?.ending?t.ending:k==='eg'&&t?.gaps?t.gaps:0;
 return <section className="compliance" aria-label="Compliance & Statutory">
  <div className="cp-head"><div><h1>Compliance &amp; Statutory</h1><p>What is due, what is done, and the proof for each site.</p></div>
   <label>Wage month <input type="month" value={month} onChange={e=>e.target.value&&setMonth(e.target.value)}/></label>
   <button type="button" className="cp-btn o" onClick={()=>void load()} disabled={busy}><RefreshCw size={15}/> Refresh</button></div>
  <div className="cp-tabs" role="tablist">{TABS.map(([k,label])=><button key={k} role="tab" type="button" aria-selected={tab===k} onClick={()=>setTab(k)}>{label}{badge(k)?<span className="cp-n">{badge(k)}</span>:null}</button>)}</div>
  {error&&<p className="cp-bad" role="alert">{error}</p>}
  {busy&&!data&&<p className="cp-mut">Reading…</p>}
  {data&&tab==='ov'&&<OverviewTab data={data} go={setTab} openLine={setOpen}/>}
  {data&&tab==='mo'&&<LinesTab title={`Monthly filing: ${monthName(month)} wages`} lead="One line per task and registration. The amounts come from the locked salary; HR types only what the portal gives back. Click a line to open its six steps." lines={data.lines.filter(l=>l.task.frequency==='monthly')} openLine={setOpen}/>}
  {tab==='cl'&&<LabourTab grant={grant}/>}
  {data&&tab==='rg'&&<RegistersTab grant={grant} sites={data.sites} month={month}/>}
  {tab==='eg'&&<ChecksTab grant={grant}/>}
  {tab==='li'&&<LicencesTab grant={grant} notice={props.notice} onChange={()=>void load()}/>}
  {data&&tab==='yr'&&<><LinesTab title="Quarterly, half-yearly and yearly" lead="Tasks that come round less often: prepare, file, record, check." lines={data.lines.filter(l=>l.task.frequency!=='monthly')} openLine={setOpen}/>
   <div className="cp-card"><h3>Gratuity: completing 5 years in {monthName(month)}</h3>
    {data.gratuity.length?<table><thead><tr><th>Employee ID</th><th>Name</th><th>Site</th><th>Date of joining</th></tr></thead><tbody>{data.gratuity.map(p=><tr key={p.code+p.site}><td>{p.code}</td><td>{p.name}</td><td>{p.site}</td><td>{dmy(p.joined)}</td></tr>)}</tbody></table>
     :<p className="cp-mut">Nobody completes 5 years this month (by the date of joining on Employee Master). Fixed-term employees (1 year) are not marked in HR Pulse.</p>}</div></>}
  {data&&tab==='ev'&&<InspectionTab grant={grant} sites={data.sites} month={month}/>}
  {tab==='ms'&&<MasterTab grant={grant} onChange={()=>void load()}/>}
  {tab==='old'&&<SettingsRegisters {...props} page="Compliance & Statutory"/>}
  {open&&<FilingPanel grant={grant} line={open} rhr={Boolean(data?.rhr)} onClose={()=>setOpen(null)} onChanged={()=>void load()}/>}
 </section>;
}

function OverviewTab({data,go,openLine}:{data:Overview;go:(t:Tab)=>void;openLine:(l:Line)=>void}){
 const t=data.tiles;
 const tiles:[number,string,string,Tab][]=[[t.over,'Overdue','bad','mo'],[t.due,'Due in the next 15 days','warn','mo'],[t.wait,'With Regional HR','','mo'],[t.done,'Done','good','mo'],
  [t.ending,'Licences ending within 60 days','warn','li'],[t.gaps,'Employees with a gap (UAN, ESIC, VTC…)','bad','eg'],[t.overLicence,'Sites above their licensed workers','bad','cl'],[t.setup,'Tasks waiting for a registration','warn','li']];
 return <>
  <div className="cp-tiles">{tiles.map(([n,label,cls,to])=><button type="button" key={label} className={'cp-tile '+(n?cls:'')} onClick={()=>go(to)}><b>{n}</b><span>{label}</span></button>)}</div>
  <div className="cp-card"><h3>The monthly cycle: who does what</h3><div className="cp-cycle">
   {[['Salary locked','Final Report locked, payslips or the Pulse-II sheet approved.','Automatic'],['Check people','UAN, ESIC number, PAN, PF wage cap, ESIC limit.','Site HR'],
     ['Make the file','PF ECR, ESIC sheet, PT and TDS statements from the salary.','Office HR'],['Upload and pay','EPFO, ESIC, state PT site. Outside HR Pulse.','Office HR'],
     ['Record','Challan / TRRN number, date, amount, the challan PDF.','Office HR'],['Checked','Regional HR ticks it; the month is then closed.','Regional HR']].map(([b,s,who],i)=>
     <div key={b}><i>{i+1}</i><b>{b}</b>{s} <small>{who}</small></div>)}</div>
   <p className="cp-mut">Reminders go on the CALIBER HR bot 5 days, 2 days and on the due date, and to Regional HR when a task is late.</p></div>
  <LinesTab title={`Calendar for ${monthName(data.month)} wages`} lines={data.lines} openLine={openLine}/>
 </>;
}

function LinesTab({title,lead,lines,openLine}:{title:string;lead?:string;lines:Line[];openLine:(l:Line)=>void}){
 return <div className="cp-card"><h3>{title}</h3>{lead&&<p className="cp-mut">{lead}</p>}
  {lines.length?<table><thead><tr><th>Due</th><th>Task</th><th>Registration</th><th>Period</th><th>From salary</th><th>Paid</th><th>Steps</th><th>Status</th></tr></thead>
   <tbody>{lines.map(l=><tr key={l.key} className={l.setup?'':'cp-click'} onClick={()=>!l.setup&&openLine(l)}>
    <td>{l.due?dmy(l.due):'—'}{l.daysLate?<small className="cp-badtext"> {l.daysLate} days late</small>:null}</td>
    <td><b>{l.task.name}</b><small>{l.task.law}{l.task.confirm?' · confirm':''}</small></td>
    <td>{l.setup?<span className="cp-mut">{l.note}</span>:l.registration?<>{l.registration.number}<small>{l.registration.title}</small></>:'Company'}</td>
    <td>{l.periodLabel}</td><td>{rupees(l.filing?.expected)}</td><td>{rupees(l.filing?.amount)}</td>
    <td>{l.of?<Bar done={l.steps||0} of={l.of}/>:null}</td><td><Status s={l.status}/></td></tr>)}</tbody></table>
   :<p className="cp-mut">Nothing in this list.</p>}</div>;
}

type Filing={task:Task&{rateNote:string;rates:Record<string,number>};registration:(Reg&{validTo:string|null})|null;period:string;periodLabel:string;due:string;status:string;today:string;payroll:boolean;
 filing:null|{id:string;status:string;peopleCheckedBy:string|null;peopleCheckedAt:string|null;fileMadeBy:string|null;fileMadeAt:string|null;figures:null|{people:number;employee:number;employer:number;amount:number;leftOut:LeftOut[];twice:number};
  reference:string|null;paidOn:string|null;amount:number|null;differenceReason:string|null;interest:number|null;fileName:string|null;hasFile:boolean;recordedBy:string|null;recordedAt:string|null;
  checkedBy:string|null;checkedAt:string|null;rejectReason:string|null;history:{at:string;by:string;action:string;note?:string}[];version:number};
 live?:{error?:string;sites?:string[];sources?:Source[];ready?:{ready:boolean;approved:boolean;locked:boolean}|null;twice?:{code:string;name:string}[];people?:number;employee?:number;employer?:number;amount?:number;leftOut?:LeftOut[];ratesSet?:boolean}};
type LeftOut={code:string;name:string;site:string;reason:string;amount:number;kept?:boolean};
type Source={site:string;sheets:{scheme:string;calcNo:string;stage:string;lines:number;approved:boolean;error:string;missing:boolean}[];slips:number;lockedDays:number;monthDays:number};
const when=(v:string|null)=>v?new Date(v).toLocaleString('en-IN',{timeZone:'Asia/Kolkata',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit'}):'';
const FILES:Record<string,string>={ECR:'PF ECR (.txt)',ESIC:'ESIC contribution sheet (Excel)',PT:'PT statement (Excel)',TDS:'TDS statement (Excel)',LWF:'LWF list (Excel)'};
const ROW_COLUMNS:Record<string,[string,string][]>={
 ESIC:[['IP Number','ip'],['IP Name','ipName'],['No of Days for which wages paid/payable during the month','days'],['Total Monthly Wages','wages'],['Reason Code for Zero workings days(numeric only; provide 0 for all other reasons- Click on the link for reference)','zeroReason'],['Last Working Day','lastDay']],
 PT:[['Employee ID','code'],['Name','name'],['Site','site'],['Gross','gross'],['Professional Tax','pt']],
 TDS:[['Employee ID','code'],['Name','name'],['Site','site'],['PAN','pan'],['Gross','gross'],['TDS','tds']],
 LWF:[['Employee ID','code'],['Name','name'],['Site','site']]};

function FilingPanel({grant,line,rhr,onClose,onChanged}:{grant:string;line:Line;rhr:boolean;onClose:()=>void;onChanged:()=>void}){
 const[f,setF]=useState<Filing|null>(null),[err,setErr]=useState(''),[busy,setBusy]=useState(false),[done,setDone]=useState('');
 const[ref,setRef]=useState(''),[paidOn,setPaidOn]=useState(''),[amount,setAmount]=useState(''),[reason,setReason]=useState(''),[file,setFile]=useState<File|null>(null),[back,setBack]=useState('');
 const q=`task=${encodeURIComponent(line.task.code)}&registration=${encodeURIComponent(line.registration?.id||'')}&period=${encodeURIComponent(line.period)}`;
 const read=useCallback(async()=>{setErr('');try{const r=await api<Filing>(grant,`compliance?view=filing&live=1&${q}`,'GET',undefined,90000);setF(r);
  if(r.filing){setRef(r.filing.reference||'');setPaidOn(r.filing.paidOn||'');setAmount(r.filing.amount!=null?String(r.filing.amount):'');setReason(r.filing.differenceReason||'');}}catch(e){setErr(message(e));}},[grant,q]);
 useEffect(()=>{void read();},[read]);
 const act=async(action:string,extra:Record<string,unknown>={})=>{setBusy(true);setErr('');setDone('');
  try{const r=await api<{file?:{name:string;kind:string;text?:string;makes?:string;rows?:Record<string,unknown>[]}}>(grant,'compliance','POST',{action,task:line.task.code,registration:line.registration?.id||'',period:line.period,version:f?.filing?.version,...extra},90000);
   if(r.file?.kind==='text')downloadBlob(r.file.name,new Blob([r.file.text||''],{type:'text/plain'}));
   if(r.file?.kind==='rows'&&r.file.makes){const cols=ROW_COLUMNS[r.file.makes];await downloadExcel(r.file.name,cols.map(c=>c[0]),(r.file.rows||[]).map(row=>Object.fromEntries(cols.map(([label,k])=>[label,row[k]]))));}
   setDone({checkPeople:'People checked.',makeFile:'File made and downloaded.',record:'Recorded and sent to Regional HR.',approve:'Checked and closed.',reject:'Sent back.'}[action]||'Saved.');
   await read();onChanged();}
  catch(e){setErr(message(e));}finally{setBusy(false);}};
 const record=async()=>{const data=file?await toBase64(file):null;await act('record',{reference:ref,paidOn,amount:Number(amount),reason,file:data?{name:file!.name,data}:null});};
 const proof=async()=>{try{const r=await api<{name:string;type:string;data:string}>(grant,`compliance?view=proof&of=filing&id=${f!.filing!.id}`);downloadBlob(r.name,fromBase64(r.data,r.type));}catch(e){setErr(message(e));}};
 const fl=f?.filing,makes=line.task.makes,closed=fl?.status==='DONE'||fl?.status==='WITH_RHR',live=f?.live;
 const n=makes==='NONE'?4:6,doneSteps=f?(fl?.status==='DONE'?n:fl?.status==='WITH_RHR'?n-1:makes==='NONE'?0:fl?.fileMadeAt?3:fl?.peopleCheckedAt?2:live?.ready?.ready?1:0):0;
 const cls=(i:number)=>i<doneSteps?'d':i===doneSteps?'c':'';
 const expected=fl?.figures?.amount??null,diff=expected!=null&&amount!==''&&Math.abs(Number(amount)-expected)>=1;
 const step=(i:number,title:string,who:string,body:ReactNode)=><li className={cls(i)} key={title}><b>{title}</b><span className="cp-who">{who}</span>{body}</li>;
 const recordStep=<div>
  {fl?.rejectReason&&fl.status==='OPEN'&&<p className="cp-bad">Sent back: {fl.rejectReason}</p>}
  <div className="cp-field"><label htmlFor="cp-ref">{makes==='ECR'?'TRRN':'Challan / acknowledgement no.'}</label><input id="cp-ref" value={ref} disabled={closed} onChange={e=>setRef(e.target.value)}/></div>
  <div className="cp-field"><label htmlFor="cp-paid">Paid / filed on</label><input id="cp-paid" type="date" value={paidOn} max={f?.today} disabled={closed} onChange={e=>setPaidOn(e.target.value)}/></div>
  <div className="cp-field"><label htmlFor="cp-amt">Amount paid (₹)</label><input id="cp-amt" inputMode="decimal" value={amount} disabled={closed} onChange={e=>setAmount(e.target.value)}/></div>
  {diff&&!closed&&<div className="cp-field"><label htmlFor="cp-why">Why it differs from {rupees(expected)}</label><input id="cp-why" value={reason} onChange={e=>setReason(e.target.value)}/></div>}
  {!closed&&<div className="cp-field"><label htmlFor="cp-file">Challan PDF</label><input id="cp-file" type="file" accept="application/pdf,image/jpeg,image/png" onChange={e=>setFile(e.target.files?.[0]||null)}/></div>}
  {fl?.hasFile&&<p><button type="button" className="cp-btn o" onClick={()=>void proof()}>View {fl.fileName}</button></p>}
  {f?.due&&paidOn>f.due&&<p className="cp-warntext">Paid {Math.round((Date.parse(paidOn)-Date.parse(f.due))/86_400_000)} days after the due date.{['ECR','ESIC'].includes(makes)?' Interest at 12% a year is added by the portal; damages are worked out by EPFO / ESIC.':''}</p>}
  {fl?.status==='WITH_RHR'&&<p className="cp-mut">Recorded by {fl.recordedBy} on {when(fl.recordedAt)}.</p>}
  {!closed&&<button type="button" className="cp-btn" disabled={busy||(makes!=='NONE'&&!fl?.fileMadeAt)} onClick={()=>void record()}>Save and send to Regional HR</button>}
 </div>;
 const rhrStep=<div>{fl?.status==='DONE'?<p className="cp-mut">Checked by {fl.checkedBy} on {when(fl.checkedAt)}.</p>:fl?.status==='WITH_RHR'&&rhr?<>
  <div className="cp-row"><button type="button" className="cp-btn" disabled={busy} onClick={()=>void act('approve')}>Approve</button>
  <input aria-label="Reason to send back" placeholder="Reason to send back" value={back} onChange={e=>setBack(e.target.value)}/><button type="button" className="cp-btn o" disabled={busy} onClick={()=>void act('reject',{reason:back})}>Send back</button></div></>
  :<p className="cp-mut">Approve on this page or on the CALIBER HR bot; Send back with a reason returns it to the recording step.</p>}</div>;
 return <SidePanel title={line.task.name} sub={<>{line.registration?`${line.registration.number} · `:''}{line.periodLabel}{f?.due?` · due ${dmy(f.due)}`:''}</>} busy={busy} onClose={onClose}>
  {err&&<p className="cp-bad" role="alert">{err}</p>}{done&&<p className="cp-goodtext" role="status">{done}</p>}
  {!f&&!err&&<p className="cp-mut">Reading the salary of {line.periodLabel}…</p>}
  {f&&<ol className="cp-steplist">{makes==='NONE'?[
   step(0,'Prepare',line.task.prepares||'Office HR',<p className="cp-mut">{f.task.rateNote||'Prepared outside HR Pulse from the year’s records.'}</p>),
   step(1,'File or pay on the portal',`${line.task.prepares||'Office HR'}, outside HR Pulse`,<p className="cp-mut">With the company’s own login; HR Pulse never keeps portal passwords.</p>),
   step(2,'Record what the portal gave',line.task.prepares||'Office HR',recordStep),
   step(3,`Checked by ${line.task.checks||'Regional HR'}`,line.task.checks||'Regional HR',rhrStep)]:[
   step(0,`Salary of ${line.periodLabel} locked`,'Automatic',live?.error?<p className="cp-bad">{live.error}</p>:makes==='LWF'?<p className="cp-mut">Everybody on the roll on {line.periodLabel.slice(-4)} period end; no salary is read.</p>:
    <ul>{(live?.sources||[]).map(s=><li key={s.site}><b>{s.site}</b>: {s.sheets.map(x=>x.lines?`${x.scheme} ${x.calcNo} (${x.stage||'saved'}${x.approved?'':', not approved yet'})`:x.error?`${x.scheme}: ${x.error}`:`${x.scheme}: no sheet`).join(' · ')}{s.slips?` · ${s.slips} HR Pulse payslips`:''} · Final Report locked {s.lockedDays} of {s.monthDays} days</li>)}</ul>),
   step(1,'Check the people','Site HR',<div>{live?.leftOut?.length?<><p><b>{live.leftOut.filter(x=>!x.kept).length}</b> cannot go in the file{live.leftOut.some(x=>x.kept)?`, ${live.leftOut.filter(x=>x.kept).length} go in with a note`:''}:</p>
     <table className="cp-mini"><tbody>{live.leftOut.slice(0,200).map(x=><tr key={x.code+x.site}><td>{x.code}</td><td>{x.name}</td><td>{x.site}</td><td>{x.reason}</td></tr>)}</tbody></table></>:<p className="cp-mut">Nobody is left out.</p>}
    {live?.twice?.length?<p className="cp-warntext">{live.twice.length} people are on a Pulse-II sheet and have an HR Pulse payslip too: taken once, from the sheet.</p>:null}
    {makes==='LWF'&&!live?.ratesSet&&<p className="cp-warntext">Set the employee and employer share in the Compliance Master to work out the amount.</p>}
    {fl?.peopleCheckedAt?<p className="cp-mut">Checked by {fl.peopleCheckedBy} on {when(fl.peopleCheckedAt)}.</p>:!closed&&<button type="button" className="cp-btn" disabled={busy||Boolean(live?.error)} onClick={()=>void act('checkPeople')}>Checked: go on</button>}</div>),
   step(2,'Make the file','Office HR',<div><p>{live?.people??0} people · employee {rupees(live?.employee)} · employer {rupees(live?.employer)} · <b>total {rupees(live?.amount)}</b></p>
    {makes==='ECR'&&<p className="cp-mut">The EPFO portal adds EDLI and admin charges to the challan.</p>}
    {fl?.fileMadeAt&&<p className="cp-mut">Made by {fl.fileMadeBy} on {when(fl.fileMadeAt)}: {fl.figures?.people} people, {rupees(fl.figures?.amount)}.</p>}
    {!closed&&<button type="button" className="cp-btn" disabled={busy||!fl?.peopleCheckedAt} onClick={()=>void act('makeFile')}>Download {FILES[makes]||'file'}</button>}</div>),
   step(3,'Upload on the portal and pay','Office HR, outside HR Pulse',<p className="cp-mut">Sign in with the company’s own login, upload the file, check the portal’s totals match, generate the challan and pay. HR Pulse never keeps portal passwords.</p>),
   step(4,'Record what the portal gave','Office HR',recordStep),
   step(5,'Checked by Regional HR','Regional HR',rhrStep)]}</ol>}
  {fl?.history?.length?<details className="cp-history"><summary>History</summary><ul>{fl.history.map((h,i)=><li key={i}>{when(h.at)} · {h.by} · {h.action.replace(/_/g,' ').toLowerCase()}{h.note?`: ${h.note}`:''}</li>)}</ul></details>:null}
 </SidePanel>;
}

function useView<T>(grant:string,path:string|null){
 const[v,setV]=useState<T|null>(null),[err,setErr]=useState(''),[tick,setTick]=useState(0);
 useEffect(()=>{if(!path)return;let live=true;setErr('');api<T>(grant,path,'GET',undefined,90000).then(r=>{if(live)setV(r);},e=>{if(live)setErr(message(e));});return()=>{live=false;};},[grant,path,tick]);
 return {v,err,again:()=>setTick(t=>t+1)};
}

function LabourTab({grant}:{grant:string}){
 type R={siteId:string;site:string;region:string;licence:null|{number:string;principal:string;validTo:string|null;workers:number|null};active:number;vtcDue:number;medicalDue:number;over:boolean;ending:boolean;returnStatus:string};
 const {v,err}=useView<{rows:R[];halfYearLabel:string}>(grant,'compliance?view=labour');
 if(err)return <p className="cp-bad">{err}</p>;if(!v)return <p className="cp-mut">Reading…</p>;
 return <><div className="cp-card"><h3>Contract labour and mine rules, site by site</h3>
  <p className="cp-mut">Each coal site's contractor licence from the principal employer, the workers it allows against the workers on Employee Master today, and the VTC and medical checks due.</p>
  <table><thead><tr><th>Site</th><th>Principal employer</th><th>Licence no.</th><th>Valid to</th><th>Workers allowed</th><th>On Employee Master</th><th>VTC due</th><th>Medical due</th><th>Return {v.halfYearLabel}</th></tr></thead>
  <tbody>{v.rows.map(r=><tr key={r.siteId}><td><b>{r.site}</b></td><td>{r.licence?.principal||r.region}</td><td>{r.licence?.number||<span className="cp-mut">Add under Licences</span>}</td>
   <td>{r.licence?.validTo?<span className={r.ending?'cp-pill due':''}>{dmy(r.licence.validTo)}</span>:'—'}</td><td>{r.licence?.workers?.toLocaleString('en-IN')??'—'}</td>
   <td>{r.over?<span className="cp-pill over">{r.active}</span>:r.active.toLocaleString('en-IN')}</td><td>{r.vtcDue||'—'}</td><td>{r.medicalDue||'—'}</td><td><Status s={r.returnStatus}/></td></tr>)}</tbody></table>
  {v.rows.filter(r=>r.over).map(r=><p key={r.siteId} className="cp-bad"><b>{r.site} has {r.active} active workers; its licence allows {r.licence?.workers}.</b> The licence needs amending for more workers. The joining form warns about it but does not stop the joining.</p>)}</div>
  <div className="cp-card"><h3>Steps for a new worker at a mine</h3><ol className="cp-steplist">
   {[['Joining form approved','Site HR → Directors','Age 18 or more (already checked).'],['Initial medical examination (IME)','Site HR','Medical validity entered on Employee Master.'],
     ['Basic vocational training (VTC)','Site HR','OD of duty type VTC training; VTC certificate and validity on Employee Master.'],['Entered in the register of workmen','Automatic','From Employee Master, with the date of joining.'],
     ['Periodic medical and refresher training','Reminder','Shown under Employee checks 60 days before the validity ends.']].map(([b,who,s])=><li key={b}><b>{b}</b><span className="cp-who">{who}</span><p className="cp-mut">{s}</p></li>)}</ol></div></>;
}

function RegistersTab({grant,sites,month}:{grant:string;sites:Overview['sites'];month:string}){
 const LIST=[['workmen','Register of workmen'],['muster','Muster roll (attendance)'],['wages','Register of wages'],['deductions','Deductions, fines and advances'],['overtime','Overtime register'],
  ['leave','Leave register'],['vtc','Vocational training register (mines)'],['medical','Medical examination register (mines)'],['slips','Wage slips'],['accident','Accident register']];
 const[site,setSite]=useState(siteIdChoices(sites)[0]?.value||''),[kind,setKind]=useState(''),[m,setM]=useState(month);
 const {v,err}=useView<{register:{label:string;from:string};site:string;columns:{key:string;label:string}[];rows:Record<string,unknown>[];note?:string}>(grant,kind&&site?`compliance?view=register&kind=${kind}&site=${site}&month=${m}`:null);
 return <div className="cp-card"><h3>Registers, made from what HR Pulse already has</h3>
  <p className="cp-mut">Choose a site, a month and a register. Print/Export above the table gives PDF and Excel. A register whose data is not held says so.</p>
  <div className="cp-row"><label>Site <select value={site} onChange={e=>setSite(e.target.value)}>{siteIdChoices(sites,site).map(s=><option key={s.value} value={s.value}>{s.label}</option>)}</select></label>
   <label>Month <input type="month" value={m} onChange={e=>e.target.value&&setM(e.target.value)}/></label></div>
  <div className="cp-chips">{LIST.map(([k,label])=><button type="button" key={k} aria-pressed={kind===k} onClick={()=>setKind(k)}>{label}</button>)}</div>
  {err&&<p className="cp-bad">{err}</p>}
  {kind&&!v&&!err&&<p className="cp-mut">Reading…</p>}
  {v&&(v.rows.length?<><h4>{v.register.label} · {v.site} · {monthName(m)}</h4><p className="cp-mut">From: {v.register.from}</p>
   <div className="cp-scroll"><table><thead><tr>{v.columns.map(c=><th key={c.key}>{c.label}</th>)}</tr></thead><tbody>{v.rows.map((r,i)=><tr key={i}>{v.columns.map(c=><td key={c.key}>{String(r[c.key]??'')}</td>)}</tr>)}</tbody></table></div></>
   :<p className="cp-mut">{v.note||'Nothing held for this month.'}</p>)}
 </div>;
}

function ChecksTab({grant}:{grant:string}){
 type Row={key:string;label:string;why:string;coal:boolean;by:Record<string,number|null>;total:number};
 const {v,err}=useView<{sites:{id:string;name:string}[];rows:Row[]}>(grant,'compliance?view=checks');
 const[pick,setPick]=useState<{check:string;site:string;label:string}|null>(null);
 const list=useView<{check:{label:string};people:{code:string;name:string;site:string;designation:string;detail:string}[]}>(grant,pick?`compliance?view=people&check=${pick.check}&site=${pick.site}`:null);
 if(err)return <p className="cp-bad">{err}</p>;if(!v)return <p className="cp-mut">Reading…</p>;
 return <div className="cp-card"><h3>Employee checks</h3><p className="cp-mut">Active people whose details would make a filing fail or a register incomplete. Click a number for the people; correct them with Edit on Employee Master.</p>
  <div className="cp-scroll"><table><thead><tr><th>Check</th><th>Why it matters</th>{v.sites.map(s=><th key={s.id}>{s.name}</th>)}<th>Total</th></tr></thead>
  <tbody>{v.rows.map(r=><tr key={r.key}><td><b>{r.label}</b></td><td className="cp-mut">{r.why}</td>{v.sites.map(s=>{const n=r.by[s.id];return <td key={s.id}>{n==null?'':n?<button type="button" className="cp-link" onClick={()=>setPick({check:r.key,site:s.id,label:`${r.label} · ${s.name}`})}>{n}</button>:'—'}</td>;})}
   <td>{r.total?<button type="button" className="cp-link" onClick={()=>setPick({check:r.key,site:'',label:r.label})}><b>{r.total}</b></button>:'—'}</td></tr>)}</tbody></table></div>
  {pick&&<SidePanel title={pick.label} onClose={()=>setPick(null)}>{list.err&&<p className="cp-bad">{list.err}</p>}{!list.v&&!list.err&&<p className="cp-mut">Reading…</p>}
   {list.v&&<table><thead><tr><th>Employee ID</th><th>Name</th><th>Site</th><th>Designation</th><th></th></tr></thead><tbody>{list.v.people.map(p=><tr key={p.code+p.site}><td>{p.code}</td><td>{p.name}</td><td>{p.site}</td><td>{p.designation}</td><td>{p.detail}</td></tr>)}</tbody></table>}</SidePanel>}
 </div>;
}

type RegLine={id:string;kind:string;number:string;title:string;siteIds:string[];sites:string[];issuedBy:string;principal:string;validFrom:string|null;validTo:string|null;workers:number|null;fileName:string|null;hasFile:boolean;remarks:string;addedBy:string;endedAt:string|null;endReason:string|null};
function LicencesTab({grant,notice,onChange}:{grant:string;notice:(m:string)=>void;onChange:()=>void}){
 const {v,err,again}=useView<{headOffice:boolean;today:string;kinds:Record<string,string>;sites:{id:string;name:string}[];registrations:RegLine[]}>(grant,'compliance?view=registrations');
 const[form,setForm]=useState<null|{replaces?:RegLine}>(null),[showEnded,setShowEnded]=useState(false),[ending,setEnding]=useState<RegLine|null>(null);
 if(err)return <p className="cp-bad">{err}</p>;if(!v)return <p className="cp-mut">Reading…</p>;
 const soon=(r:RegLine)=>r.validTo&&r.validTo<=new Date(Date.parse(v.today)+60*86_400_000).toISOString().slice(0,10);
 const view=async(r:RegLine)=>{try{const f=await api<{name:string;type:string;data:string}>(grant,`compliance?view=proof&of=registration&id=${r.id}`);downloadBlob(f.name,fromBase64(f.data,f.type));}catch(e){notice(message(e));}};
 const list=v.registrations.filter(r=>showEnded||!r.endedAt);
 return <div className="cp-card"><h3>Licences and registrations</h3>
  <p className="cp-mut">One line per number the company holds. A line ending within 60 days turns orange; Regional HR and who added it are reminded at 60, 30 and 7 days. Renewing adds a new line and keeps the old one.</p>
  <div className="cp-row">{v.headOffice?<button type="button" className="cp-btn" onClick={()=>setForm({})}>+ Add licence / registration</button>:<span className="cp-mut">Head office login only adds or changes these; your login reads.</span>}
   <label><input type="checkbox" checked={showEnded} onChange={e=>setShowEnded(e.target.checked)}/> Show ended</label></div>
  {list.length?<table><thead><tr><th>What</th><th>Number</th><th>For</th><th>Issued by</th><th>Valid to</th><th>Workers</th><th>Copy</th><th>Status</th>{v.headOffice&&<th/>}</tr></thead>
   <tbody>{list.map(r=><tr key={r.id}><td><b>{v.kinds[r.kind]||r.kind}</b>{r.title&&<small>{r.title}</small>}</td><td>{r.number}</td><td>{r.sites.join(', ')||'All sites'}</td><td>{r.issuedBy}{r.principal&&<small>Principal: {r.principal}</small>}</td>
    <td>{r.validTo?dmy(r.validTo):'—'}</td><td>{r.workers??'—'}</td><td>{r.hasFile?<button type="button" className="cp-link" onClick={()=>void view(r)}>View</button>:<span className="cp-badtext">Missing</span>}</td>
    <td>{r.endedAt?<span className="cp-pill na">Ended{r.endReason?`: ${r.endReason}`:''}</span>:r.validTo&&r.validTo<v.today?<span className="cp-pill over">Ended {dmy(r.validTo)}</span>:soon(r)?<span className="cp-pill due">Ends within 60 days</span>:<span className="cp-pill done">In force</span>}</td>
    {v.headOffice&&<td>{!r.endedAt&&<div className="cp-row"><button type="button" className="cp-btn o" onClick={()=>setForm({replaces:r})}>Renew</button><button type="button" className="cp-btn o" onClick={()=>setEnding(r)}>End</button></div>}</td>}</tr>)}</tbody></table>
   :<p className="cp-mut">No licence or registration saved yet. Add the PF code, ESIC code, PT, LWF, TAN and each site's contractor licence so that the monthly filings can be made.</p>}
  {form&&<RegistrationForm grant={grant} kinds={v.kinds} sites={v.sites} replaces={form.replaces} onClose={()=>setForm(null)} onSaved={()=>{setForm(null);again();onChange();notice('Saved.');}}/>}
  {ending&&<EndForm grant={grant} line={ending} onClose={()=>setEnding(null)} onSaved={()=>{setEnding(null);again();onChange();}}/>}
 </div>;
}
function RegistrationForm({grant,kinds,sites,replaces,onClose,onSaved}:{grant:string;kinds:Record<string,string>;sites:{id:string;name:string}[];replaces?:RegLine;onClose:()=>void;onSaved:()=>void}){
 const[f,setF]=useState({kind:replaces?.kind||'PF',number:replaces?.number||'',title:replaces?.title||'',issuedBy:replaces?.issuedBy||'',principal:replaces?.principal||'',validFrom:'',validTo:'',workers:replaces?.workers?String(replaces.workers):'',remarks:''});
 const[siteIdsSel,setSites]=useState<string[]>(replaces?.siteIds||[]),[file,setFile]=useState<File|null>(null),[err,setErr]=useState(''),[busy,setBusy]=useState(false);
 const set=(k:keyof typeof f)=>(e:{target:{value:string}})=>setF(x=>({...x,[k]:e.target.value}));
 const save=async()=>{setBusy(true);setErr('');try{const data=file?await toBase64(file):null;
  await api(grant,'compliance','POST',{action:'addRegistration',...f,siteIds:siteIdsSel,replaces:replaces?.id||'',file:data?{name:file!.name,data}:null},60000);onSaved();}catch(e){setErr(message(e));}finally{setBusy(false);}};
 const one=f.kind==='CLRA';
 return <SidePanel title={replaces?`Renew ${replaces.number}`:'Add licence / registration'} busy={busy} onClose={onClose}>
  {err&&<p className="cp-bad" role="alert">{err}</p>}
  <div className="cp-field"><label htmlFor="rf-kind">What</label><select id="rf-kind" value={f.kind} disabled={Boolean(replaces)} onChange={set('kind')}>{Object.entries(kinds).map(([k,l])=><option key={k} value={k}>{l}</option>)}</select></div>
  <div className="cp-field"><label htmlFor="rf-no">Number</label><input id="rf-no" value={f.number} onChange={set('number')}/></div>
  <div className="cp-field"><label htmlFor="rf-title">Name / note</label><input id="rf-title" value={f.title} onChange={set('title')}/></div>
  <div className="cp-field"><label htmlFor="rf-by">Issued by</label><input id="rf-by" value={f.issuedBy} onChange={set('issuedBy')}/></div>
  {one&&<div className="cp-field"><label htmlFor="rf-pe">Principal employer</label><input id="rf-pe" placeholder="NCL / WCL" value={f.principal} onChange={set('principal')}/></div>}
  <div className="cp-field"><label htmlFor="rf-from">Valid from</label><input id="rf-from" type="date" value={f.validFrom} onChange={set('validFrom')}/></div>
  <div className="cp-field"><label htmlFor="rf-to">Valid to</label><input id="rf-to" type="date" value={f.validTo} onChange={set('validTo')}/></div>
  {one&&<div className="cp-field"><label htmlFor="rf-w">Workers allowed</label><input id="rf-w" inputMode="numeric" value={f.workers} onChange={set('workers')}/></div>}
  <fieldset className="cp-sites"><legend>{one?'Site (one)':'Sites it covers (none = all sites)'}</legend>{sites.map(s=><label key={s.id}><input type={one?'radio':'checkbox'} name="rf-site" checked={siteIdsSel.includes(s.id)}
   onChange={e=>setSites(x=>one?[s.id]:e.target.checked?[...x,s.id]:x.filter(id=>id!==s.id))}/> {s.name}</label>)}</fieldset>
  <div className="cp-field"><label htmlFor="rf-file">Copy (PDF / picture)</label><input id="rf-file" type="file" accept="application/pdf,image/jpeg,image/png" onChange={e=>setFile(e.target.files?.[0]||null)}/></div>
  <div className="cp-field"><label htmlFor="rf-rem">Remarks</label><input id="rf-rem" value={f.remarks} onChange={set('remarks')}/></div>
  <button type="button" className="cp-btn" disabled={busy} onClick={()=>void save()}>Save</button>
 </SidePanel>;
}
function EndForm({grant,line,onClose,onSaved}:{grant:string;line:RegLine;onClose:()=>void;onSaved:()=>void}){
 const[reason,setReason]=useState(''),[err,setErr]=useState(''),[busy,setBusy]=useState(false);
 return <SidePanel title={`End ${line.number}`} busy={busy} onClose={onClose}>{err&&<p className="cp-bad" role="alert">{err}</p>}
  <div className="cp-field"><label htmlFor="ef-r">Why it ends</label><input id="ef-r" value={reason} onChange={e=>setReason(e.target.value)}/></div>
  <button type="button" className="cp-btn" disabled={busy} onClick={async()=>{setBusy(true);setErr('');try{await api(grant,'compliance','POST',{action:'endRegistration',id:line.id,reason});onSaved();}catch(e){setErr(message(e));}finally{setBusy(false);}}}>End it</button></SidePanel>;
}

function InspectionTab({grant,sites,month}:{grant:string;sites:Overview['sites'];month:string}){
 const year=Number(month.slice(0,4)),fyStart=Number(month.slice(5,7))>=4?`${year}-04`:`${year-1}-04`;
 const[site,setSite]=useState(siteIdChoices(sites)[0]?.value||''),[from,setFrom]=useState(fyStart),[to,setTo]=useState(month),[inc,setInc]=useState({registers:true,challans:true,licences:true});
 const[busy,setBusy]=useState(false),[err,setErr]=useState(''),[done,setDone]=useState('');
 const make=async()=>{setBusy(true);setErr('');setDone('');try{const r=await api<{name:string;data:string;count:number}>(grant,'compliance','POST',{action:'inspection',site,from,to,include:inc},240000);
  downloadBlob(r.name,fromBase64(r.data,'application/zip'));setDone(`${r.count} files in ${r.name}. The cover sheet lists what is in it and what is missing.`);}catch(e){setErr(message(e));}finally{setBusy(false);}};
 return <div className="cp-card"><h3>Inspection file</h3><p className="cp-mut">For an inspector or the principal employer: one ZIP with the registers, the challans, the licences and a cover sheet of what is in it and what is missing. At most 12 months.</p>
  <div className="cp-row"><label>Site <select value={site} onChange={e=>setSite(e.target.value)}>{siteIdChoices(sites,site).map(s=><option key={s.value} value={s.value}>{s.label}</option>)}</select></label>
   <label>From <input type="month" value={from} onChange={e=>setFrom(e.target.value)}/></label><label>To <input type="month" value={to} onChange={e=>setTo(e.target.value)}/></label></div>
  <div className="cp-row">{([['registers','Registers'],['challans','Challans and receipts'],['licences','Licences']] as const).map(([k,l])=><label key={k}><input type="checkbox" checked={inc[k]} onChange={e=>setInc(x=>({...x,[k]:e.target.checked}))}/> {l}</label>)}</div>
  <button type="button" className="cp-btn" disabled={busy||!site} onClick={()=>void make()}>{busy?'Making the file…':'Make inspection file (ZIP)'}</button>
  {err&&<p className="cp-bad" role="alert">{err}</p>}{done&&<p className="cp-goodtext" role="status">{done}</p>}</div>;
}

type MTask=Task&{dueDay:number|null;marchDue:string;dues:string[];rateNote:string;rates:Record<string,number>;appliesTo:string;active:boolean;version:number;updatedBy:string};
function MasterTab({grant,onChange}:{grant:string;onChange:()=>void}){
 const {v,err,again}=useView<{headOffice:boolean;tasks:MTask[];kinds:Record<string,string>}>(grant,'compliance?view=tasks');
 const[edit,setEdit]=useState<MTask|null>(null);
 if(err)return <p className="cp-bad">{err}</p>;if(!v)return <p className="cp-mut">Reading…</p>;
 const due=(t:MTask)=>t.frequency==='monthly'?`${t.dueDay===31?'Last day':t.dueDay+'th'} of next month${t.marchDue?` (March: ${t.marchDue.slice(3)}-${t.marchDue.slice(0,2)})`:''}`:t.dues.map(d=>`${d.slice(3)}-${d.slice(0,2)}`).join(', ');
 return <div className="cp-card"><h3>Compliance Master</h3><p className="cp-mut">The tasks, their due dates, who prepares and who checks them, and the rates. A change applies to the months not yet recorded. Head office login only; every change is in the audit log.</p>
  <table><thead><tr><th>Task</th><th>Law</th><th>How often</th><th>Due</th><th>Rate / limit</th><th>Filed under</th><th>Prepares</th><th>Checks</th><th>Applies to</th>{v.headOffice&&<th/>}</tr></thead>
  <tbody>{v.tasks.map(t=><tr key={t.code} className={t.active?'':'cp-off'}><td><b>{t.name}</b>{!t.active&&<small>Switched off</small>}</td><td className="cp-mut">{t.law}</td><td>{t.frequency}</td><td>{due(t)}{t.confirm&&<span className="cp-pill due">confirm</span>}</td>
   <td>{t.rateNote}{t.rates?.employee!=null&&<small>Employee ₹{t.rates.employee}, employer ₹{t.rates.employer??0}</small>}</td><td>{v.kinds[t.registration]||'Company'}</td><td>{t.prepares}</td><td>{t.checks}</td><td>{t.appliesTo}</td>
   {v.headOffice&&<td><button type="button" className="cp-btn o" onClick={()=>setEdit(t)}>Edit</button></td>}</tr>)}</tbody></table>
  <p className="cp-warntext">Lines marked confirm are starting values: PT and LWF dates and rates differ between Madhya Pradesh and Maharashtra, and the Labour Code rules may move some dates. Office HR, who files them, checks each against the current notification and then clears the mark.</p>
  {edit&&<TaskForm grant={grant} task={edit} onClose={()=>setEdit(null)} onSaved={()=>{setEdit(null);again();onChange();}}/>}
 </div>;
}
function TaskForm({grant,task,onClose,onSaved}:{grant:string;task:MTask;onClose:()=>void;onSaved:()=>void}){
 const[f,setF]=useState({name:task.name,law:task.law,dueDay:String(task.dueDay??''),marchDue:task.marchDue,dues:task.dues.join(', '),rateNote:task.rateNote,employee:task.rates?.employee!=null?String(task.rates.employee):'',
  employer:task.rates?.employer!=null?String(task.rates.employer):'',prepares:task.prepares,checks:task.checks,appliesTo:task.appliesTo,confirm:task.confirm,active:task.active});
 const[err,setErr]=useState(''),[busy,setBusy]=useState(false);
 const set=(k:keyof typeof f)=>(e:{target:{value:string}})=>setF(x=>({...x,[k]:e.target.value}));
 const monthly=task.frequency==='monthly';
 const save=async()=>{setBusy(true);setErr('');try{await api(grant,'compliance','POST',{action:'saveTask',code:task.code,version:task.version,...f,dueDay:Number(f.dueDay),rates:{employee:f.employee,employer:f.employer}});onSaved();}catch(e){setErr(message(e));}finally{setBusy(false);}};
 const field=(k:keyof typeof f,label:string,hint?:string)=><div className="cp-field" key={k}><label htmlFor={'tf-'+k}>{label}</label><input id={'tf-'+k} value={String(f[k])} placeholder={hint} onChange={set(k)}/></div>;
 return <SidePanel title={`Edit ${task.name}`} sub={`${task.frequency} · last changed by ${task.updatedBy}`} busy={busy} onClose={onClose}>
  {err&&<p className="cp-bad" role="alert">{err}</p>}
  {field('name','Name')}{field('law','Law')}
  {monthly?<>{field('dueDay','Due day of next month','1 to 31; 31 = last day')}{field('marchDue','March wages due (MM-DD)','blank = as other months')}</>:field('dues','Due dates (MM-DD, commas)','07-15, 01-15')}
  {field('rateNote','Rate / limit used')}
  {task.makes==='LWF'&&<>{field('employee','Employee share (₹)')}{field('employer','Employer share (₹)')}</>}
  {field('prepares','Prepares')}{field('checks','Checks')}{field('appliesTo','Applies to')}
  <label className="cp-check"><input type="checkbox" checked={f.confirm} onChange={e=>setF(x=>({...x,confirm:e.target.checked}))}/> Still to be confirmed by Office HR</label>
  <label className="cp-check"><input type="checkbox" checked={f.active} onChange={e=>setF(x=>({...x,active:e.target.checked}))}/> On the calendar</label>
  <button type="button" className="cp-btn" disabled={busy} onClick={()=>void save()}>Save</button>
 </SidePanel>;
}

export const complianceTabs=TABS.map(([,label])=>label);
export const useComplianceTabs=()=>useMemo(()=>complianceTabs,[]);

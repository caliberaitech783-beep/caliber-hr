/* Bank updates across employees (server/bank-accounts.mjs; owner, 31 Dec 2026: "a single bulk OTP should be gone to the all
   updated bank account peoples. So make a separate waiting list", "the otp should be directly go to RHR", "i want the detailed
   report for this bank updation"; docs/Bank-Accounts-Bulk-OTP-Preview.html, all 16 points approved).
   One window with three tabs: the waiting list with the RHR's one OTP, the Salary check, and the Bank update report. Opened from
   Employee Master › Bank Details and from HR Analytics › Serial No. 1. A name opens that employee's Bank accounts.
   Plain <div>s (never <header>, <aside>, <nav>: the theme paints those). */
import {useCallback,useEffect,useMemo,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {Banknote,Eye,RefreshCw,Send,Trash2,Undo2,X} from 'lucide-react';
import {api} from './api';
import {OtpBox} from './OtpPin';
import {matchesSmartSearch} from '../server/smart-search.mjs';
import BankAccounts from './BankAccounts';
import BankOtp,{type OtpList} from './BankOtp';
import {usePassbook} from './bankPassbook';
import SmartPrintToolbar from './smartPrint/SmartPrintToolbar';
import {listKey,type SpColumn} from './smartPrint/smartPrintModel';
import './bank-accounts.css';

export type BankTab='waiting'|'check'|'report';
type Bank={bankName:string;accountNo:string;ifsc:string;branch:string};
export type WaitRow=Bank&{id:string;person:string;code:string;name:string;site:string;rhr:string[];old:Bank|null;state:'RHR'|'SENT'|'BACK';note:string;salary:boolean;reason:string;file:boolean;by:string;at:string;batch:OtpList|null;mayReturn:boolean};
type Waiting={rows:WaitRow[];batches:OtpList[]};
type Saved={saved:{code:string;name:string;salary:boolean;from:string}[];refused:{code:string;name:string;reason:string}[]};
type Check={at:string;sites:{site:string;rhr:string;employees:number;ready:number;waiting:number;none:number}[];people:{person:string;code:string;name:string;site:string;designation:string;kind:'waiting'|'none';wrong:string;todo:string}[]};
export type ReportRow={id:string;person:string;code:string;name:string;site:string;gone:boolean;oldBank:string;oldAccount:string;oldIfsc:string;oldBranch:string;newBank:string;newAccount:string;newIfsc:string;newBranch:string;use:string;reason:string;
  passbook:string;file:{person?:string;account?:string;request?:string}|null;by:string;at:string;day:string;otpAt:string;approvedBy:string;approvedAt:string;status:string;note:string;from:string;pulse:string};
type Report={rows:ReportRow[];sites:{site:string;rhr:string;employees:number}[];from:string;to:string;more:boolean;max:number;pulseRead:boolean;at:string};

const n=(value:number)=>value.toLocaleString('en-IN');
const many=(value:number,word='employee')=>`${n(value)} ${word}${value===1?'':'s'}`;
const columns=(list:[string,string][]):SpColumn[]=>list.map(([key,label])=>({key,label}));
const words=(problem:unknown,other:string)=>problem instanceof Error?problem.message:other;
/* Of the lines found, those shown at once; Show more draws the next ones. Print/Export always has every line. */
const PAGE=200;
const cells=(row:Record<string,string|number>)=>Object.fromEntries(Object.entries(row).map(([key,value])=>[key,String(value)]));

const WAIT_COLUMNS=columns([['code','Employee ID'],['name','Employee'],['site','Site'],['oldBank','Present bank'],['oldAccount','Present account no.'],['newBank','New bank'],['newAccount','New account no.'],['ifsc','New IFSC'],['branch','New branch'],['use','Use'],['reason','Reason'],['status','Status'],['note','Note'],['by','Entered by'],['at','Entered on'],['rhr','RHR']]);
export const waitWords=(row:WaitRow)=>row.state==='BACK'?'Sent back':row.state==='SENT'?'OTP sent to RHR':row.note?'Not saved':'Waiting for RHR';
export const waitLines=(rows:WaitRow[])=>rows.map(row=>({code:row.code,name:row.name,site:row.site,oldBank:row.old?.bankName||'None on record',oldAccount:row.old?.accountNo||'',newBank:row.bankName,newAccount:row.accountNo,ifsc:row.ifsc,branch:row.branch,
  use:row.salary?'For salary':'Keep as Inactive',reason:row.reason,status:waitWords(row),note:row.note,by:row.by,at:row.at,rhr:row.rhr.join(' / ')}));
const FIGURES:[string,string,(row:WaitRow)=>boolean][]=[['','All',()=>true],['RHR',"Waiting for RHR's OTP",row=>row.state==='RHR'&&!row.note],['SENT','OTP sent, enter it',row=>row.state==='SENT'],['BACK','Sent back or not saved',row=>row.state==='BACK'||(row.state==='RHR'&&Boolean(row.note))]];

const BankCell=({bank,account,ifsc,branch,small}:{bank:string;account:string;ifsc?:string;branch?:string;small?:string})=>bank||account
  ?<>{bank}<small className="ba-num">a/c {account}</small>{(ifsc||branch)&&<small className="ba-num">{[ifsc,branch].filter(Boolean).join(' · ')}</small>}{small&&<small>{small}</small>}</>:<span className="ba-quiet">None on record</span>;
const Name=({row,onOpen}:{row:{person:string;name:string;code:string;gone?:boolean};onOpen:(person:string)=>void})=><>{row.person?<button type="button" className="ba-link" aria-label={`Bank accounts of ${row.name}`} title="Open the bank accounts of this employee" onClick={()=>onOpen(row.person)}><b>{row.name}</b></button>:<b>{row.name}</b>}<small>{row.code}{row.gone?' · left':''}</small></>;

/* ---- 1. The waiting list and the RHR's one OTP ---- */
function WaitingTab({grant,onOpen,onSaved,again,pick}:{pick:string;grant:string;onOpen:(person:string)=>void;onSaved:()=>void;again:number}){
  const [data,setData]=useState<Waiting>(),[error,setError]=useState(''),[said,setSaid]=useState(''),[lastRefused,setLastRefused]=useState<Saved['refused']>([]),[busy,setBusy]=useState('');
  const [figure,setFigure]=useState(pick),[site,setSite]=useState(''),[search,setSearch]=useState(''),[ticks,setTicks]=useState<Set<string>>(new Set()),[returning,setReturning]=useState<WaitRow>(),[why,setWhy]=useState(''),[limit,setLimit]=useState(PAGE);
  const passbook=usePassbook(grant,setError);
  const load=useCallback(async()=>{try{setData(await api<Waiting>(grant,'bank-accounts?waiting=1','GET',undefined,60000));}catch(problem){setError(words(problem,'The waiting list could not be read.'));}},[grant]);
  useEffect(()=>{void load();},[load,again]);
  // The ticks are for the lines on the screen: a change of the site, the search or the figure empties them.
  useEffect(()=>{setTicks(new Set());setLimit(PAGE);},[figure,site,search]);
  const rows=data?.rows||[],inSite=useMemo(()=>rows.filter(row=>(!site||row.site===site)&&matchesSmartSearch(search,row.code,row.name,row.site,row.bankName,row.accountNo,row.branch,row.old?.bankName||'',row.old?.accountNo||'',row.by,row.reason)),[rows,site,search]);
  const list=inSite.filter(FIGURES.find(one=>one[0]===figure)![2]),free=list.filter(row=>row.state==='RHR'),sites=[...new Set(rows.map(row=>row.site))].sort();
  async function act<T>(name:string,body:Record<string,unknown>,after:(out:T)=>void){
    setBusy(name);setError('');setSaid('');setLastRefused([]);
    try{after(await api<T>(grant,'bank-accounts','POST',body,220000));}
    catch(problem){setError(words(problem,'This could not be done.'));}
    finally{await load();setBusy('');}
  }
  const send=(ids:string[])=>act<{batches:OtpList[]}>('send',{action:'send',ids},out=>{setTicks(new Set());setFigure('');
    setSaid(`${out.batches.length===1?'One OTP is':out.batches.length+' OTPs are'} sent for ${many(out.batches.reduce((sum,one)=>sum+one.count,0))}: ${out.batches.map(one=>`${one.sentTo.join(' / ')} (${one.count})`).join(', ')}. Enter it below.`);});
  const off=Boolean(busy);
  if(!data)return error?<p className="ba-note bad" role="alert">{error}</p>:<p className="ba-quiet" role="status">Reading the waiting list…</p>;
  return <>
    <div className="bw-tiles">{FIGURES.map(([key,label,is])=><button key={key} type="button" aria-pressed={figure===key} onClick={()=>setFigure(key)}><b>{n(inSite.filter(is).length)}</b>{label}</button>)}</div>
    {error&&<p className="ba-note bad" role="alert">{error}</p>}
    {said&&<p className="ba-note ok" role="status">{said}</p>}
    {lastRefused.length>0&&<div className="ba-note bad" role="alert"><b>Not saved, still in this list:</b><ul>{lastRefused.map(one=><li key={one.code}>{one.name} ({one.code}): {one.reason}</li>)}</ul></div>}
    {data.batches.map(batch=><BankOtp key={batch.id} batch={batch} busy={off} onVerify={otp=>act<Saved>('verify',{action:'verify',batch:batch.id,otp},out=>{
      setSaid(out.saved.length?`${many(out.saved.length)} saved in Employee Master.${out.saved.some(one=>one.salary)?' The Directors are told on Telegram.':''}`:'');setLastRefused(out.refused);if(out.saved.length)onSaved();})}
      onResend={()=>act('resend',{action:'resend',batch:batch.id},()=>setSaid('A new OTP is sent. The earlier OTP no longer works.'))} onCancel={()=>act('cancel',{action:'cancel',batch:batch.id},()=>setSaid('The OTP request is cancelled. The employees are still in the list.'))}/>)}
    <div className="bc-filters">
      <label className="ba-field bc-grow">Search<input type="search" data-smart-search value={search} placeholder="Employee, ID, bank, account no., entered by" onChange={event=>setSearch(event.target.value)}/></label>
      <label className="ba-field">Site<select value={site} onChange={event=>setSite(event.target.value)}><option value="">All sites</option>{sites.map(one=><option key={one}>{one}</option>)}</select></label>
      <button type="button" disabled={off} onClick={()=>void load()}><RefreshCw aria-hidden="true"/>Refresh</button>
    </div>
    <div className="ba-row">
      <button type="button" disabled={off||!free.length} onClick={()=>setTicks(new Set(free.map(row=>row.id)))}>Tick all {free.length?n(free.length):''}</button>
      <button type="button" disabled={off||!ticks.size} onClick={()=>setTicks(new Set())}>Clear</button>
      <button type="button" className="ba-go" disabled={off||!ticks.size} onClick={()=>void send([...ticks])}><Send aria-hidden="true"/>{busy==='send'?'Sending…':ticks.size?`Send one OTP to RHR for ${n(ticks.size)} ticked`:'Send one OTP to RHR'}</button>
      <span className="ba-quiet">Employees of NCL and WCL sites together make one OTP for each RHR.</span>
    </div>
    {returning&&<div className="ba-panel warn" role="group" aria-label="Send back"><h3>Send back to {returning.by}</h3><p><b>{returning.name}</b> · {returning.code} · {returning.bankName} {returning.accountNo}</p>
      <label className="ba-field">Reason <b className="ba-req">*</b><input aria-label="Reason for sending back" maxLength={200} value={why} placeholder="e.g. Passbook photo is not readable" onChange={event=>setWhy(event.target.value)}/></label>
      <div className="ba-row"><button type="button" className="ba-go" disabled={off||why.trim().length<5} onClick={()=>void act('back',{action:'back',ids:[returning.id],reason:why},()=>{setSaid(`${returning.name} is sent back. ${returning.by} is told on Telegram.`);setReturning(undefined);setWhy('');})}>Send back</button><button type="button" disabled={off} onClick={()=>{setReturning(undefined);setWhy('');}}>Close</button></div></div>}
    {list.length>0&&<SmartPrintToolbar title="Bank accounts waiting for OTP" subtitle={[site||'Every site of the login',FIGURES.find(one=>one[0]===figure)![1],search&&'Search: '+search].filter(Boolean).join(' · ')} list={listKey('Bank accounts waiting for OTP',WAIT_COLUMNS)} columns={WAIT_COLUMNS} count={{shown:list.length,total:rows.length}} read={()=>({columns:WAIT_COLUMNS,rows:waitLines(list)})}/>}
    {list.length?<div className="ba-scroll"><table className="ba-table bw-table" data-smart-print="manual" aria-label="Bank accounts waiting for OTP">
      <thead><tr><th>Tick</th><th>Employee</th><th>Site</th><th>Present bank</th><th>New bank</th><th>Passbook</th><th>Status</th><th>Entered by</th><th>Actions</th></tr></thead>
      <tbody>{list.slice(0,limit).map(row=><tr key={row.id} className={ticks.has(row.id)?'on':undefined}>
        <td>{row.state==='RHR'&&<input type="checkbox" aria-label={`Tick ${row.name}`} checked={ticks.has(row.id)} disabled={off} onChange={event=>setTicks(now=>{const next=new Set(now);if(event.target.checked)next.add(row.id);else next.delete(row.id);return next;})}/>}</td>
        <td><Name row={row} onOpen={onOpen}/></td><td>{row.site}</td>
        <td><BankCell bank={row.old?.bankName||''} account={row.old?.accountNo||''}/></td>
        <td><BankCell bank={row.bankName} account={row.accountNo} ifsc={row.ifsc} branch={row.branch} small={row.salary?`For salary · ${row.reason}`:'Keep as Inactive'}/></td>
        <td>{row.file?<button type="button" className="ba-link" disabled={passbook.busy} aria-label={`View the passbook of ${row.name}`} onClick={()=>void passbook.open('request='+row.id)}><Eye aria-hidden="true"/>View</button>:<span className="ba-quiet">Not uploaded here</span>}</td>
        <td><span className={'ba-pill '+(row.state==='SENT'?'on':row.state==='BACK'||row.note?'bad':'wait')}>{waitWords(row)}</span>{row.note&&<small>{row.note}</small>}</td>
        <td>{row.by}<small>{row.at}</small></td>
        <td><div className="ba-acts">{row.mayReturn&&row.state!=='BACK'&&<button type="button" disabled={off} aria-label={`Send back ${row.name}`} onClick={()=>{setReturning(row);setWhy('');}}><Undo2 aria-hidden="true"/>Send back</button>}
          {row.state!=='SENT'&&<button type="button" disabled={off} aria-label={`Remove ${row.name} from the waiting list`} onClick={()=>{if(window.confirm(`Take the new bank of ${row.name} out of the waiting list? Nothing in Employee Master changes; it must be entered again to use it.`))void act('drop',{action:'drop',id:row.id},()=>setSaid(`${row.name} is taken out of the list. Nothing was changed.`));}}><Trash2 aria-hidden="true"/>Remove</button>}</div></td>
      </tr>)}</tbody></table></div>:<p className="ba-rule">{rows.length?'No line for this choice.':'No bank account is waiting. A new bank entered under Bank accounts of an employee with "Keep in waiting list" stands here.'}</p>}
    {list.length>limit&&<div className="ba-row"><button type="button" onClick={()=>setLimit(limit+PAGE)}>Show more ({n(list.length-limit)} left)</button></div>}
    <p className="ba-quiet">Nothing in this list is in Employee Master yet. At the RHR's OTP every employee is saved at once; one that cannot be saved is named and stays here.</p>
    {passbook.shown}
  </>;
}

/* ---- 2. Salary check ---- */
const CHECK_SITES=columns([['site','Site'],['rhr','RHR'],['employees','Employees'],['ready','Bank ready'],['waiting','Change waiting for OTP'],['none','No bank on record'],['result','Result']]);
const CHECK_PEOPLE=columns([['code','Employee ID'],['name','Employee'],['designation','Designation'],['site','Site'],['wrong','What is wrong'],['todo','What to do']]);
const resultOf=(one:{waiting:number;none:number})=>one.waiting+one.none?`${n(one.waiting+one.none)} to finish`:'Ready for salary';
function CheckTab({grant,onOpen,again,start}:{start:string;grant:string;onOpen:(person:string)=>void;again:number}){
  const [data,setData]=useState<Check>(),[error,setError]=useState(''),[site,setSite]=useState(''),[kind,setKind]=useState(start),[search,setSearch]=useState(''),[limit,setLimit]=useState(PAGE),[busy,setBusy]=useState(false);
  const load=useCallback(async()=>{setBusy(true);setError('');try{setData(await api<Check>(grant,'bank-accounts?check=1','GET',undefined,90000));}catch(problem){setError(words(problem,'The salary check could not be read.'));}finally{setBusy(false);}},[grant]);
  useEffect(()=>{void load();},[load,again]);
  useEffect(()=>setLimit(PAGE),[site,kind,search]);
  const list=useMemo(()=>(data?.people||[]).filter(one=>(!site||one.site===site)&&(!kind||one.kind===kind)&&matchesSmartSearch(search,one.code,one.name,one.site,one.designation,one.wrong)),[data,site,kind,search]);
  if(!data)return error?<p className="ba-note bad" role="alert">{error}</p>:<p className="ba-quiet" role="status">Checking the bank of every employee…</p>;
  const total=data.sites.reduce((sum,one)=>({employees:sum.employees+one.employees,ready:sum.ready+one.ready,waiting:sum.waiting+one.waiting,none:sum.none+one.none}),{employees:0,ready:0,waiting:0,none:0});
  const pick=(name:string,what='')=>{setSite(name);setKind(what);};
  return <>
    {error&&<p className="ba-note bad" role="alert">{error}</p>}
    <div className="ba-row"><h3 className="bw-h">Step 1. Site by site</h3><span className="ba-quiet">Read at {data.at}</span><button type="button" disabled={busy} onClick={()=>void load()}><RefreshCw aria-hidden="true"/>{busy?'Checking…':'Check again'}</button></div>
    <SmartPrintToolbar title="Salary check, site by site" subtitle={`Read at ${data.at}`} list={listKey('Bank salary check sites',CHECK_SITES)} columns={CHECK_SITES} count={{shown:data.sites.length,total:data.sites.length}} read={()=>({columns:CHECK_SITES,rows:data.sites.map(one=>cells({...one,result:resultOf(one)}))})}/>
    <div className="ba-scroll"><table className="ba-table" data-smart-print="manual" aria-label="Salary check, site by site"><thead><tr><th>Site</th><th>RHR</th><th>Employees</th><th>Bank ready</th><th>Change waiting for OTP</th><th>No bank on record</th><th>Result</th></tr></thead>
      <tbody>{data.sites.map(one=><tr key={one.site} className={one.site===site?'on':undefined}><td><button type="button" className="ba-link" onClick={()=>pick(one.site===site&&!kind?'':one.site)}>{one.site}</button></td><td>{one.rhr}</td><td>{n(one.employees)}</td><td>{n(one.ready)}</td>
        <td>{one.waiting?<button type="button" className="ba-link" aria-label={`${one.waiting} waiting at ${one.site}`} onClick={()=>pick(one.site,'waiting')}>{n(one.waiting)}</button>:0}</td><td>{one.none?<button type="button" className="ba-link" aria-label={`${one.none} without a bank at ${one.site}`} onClick={()=>pick(one.site,'none')}>{n(one.none)}</button>:0}</td>
        <td><span className={'ba-pill '+(one.waiting+one.none?'bad':'on')}>{resultOf(one)}</span></td></tr>)}
        <tr className="ba-total"><td>Total</td><td/><td>{n(total.employees)}</td><td>{n(total.ready)}</td><td>{n(total.waiting)}</td><td>{n(total.none)}</td><td>{resultOf(total)}</td></tr></tbody></table></div>
    <h3 className="bw-h">Step 2. Employees to finish before the salary, {site||'all sites'} ({n(list.length)})</h3>
    <div className="bc-filters">
      <label className="ba-field bc-grow">Search<input type="search" data-smart-search value={search} placeholder="Employee, ID, designation" onChange={event=>setSearch(event.target.value)}/></label>
      <label className="ba-field">Site<select value={site} onChange={event=>setSite(event.target.value)}><option value="">All sites</option>{data.sites.map(one=><option key={one.site}>{one.site}</option>)}</select></label>
      <label className="ba-field">Show<select value={kind} onChange={event=>setKind(event.target.value)}><option value="">All</option><option value="waiting">Change waiting for OTP</option><option value="none">No bank on record</option></select></label>
    </div>
    {list.length>0&&<SmartPrintToolbar title="Employees to finish before the salary" subtitle={[site||'Every site of the login',kind==='waiting'?'Change waiting for OTP':kind==='none'?'No bank on record':'',search&&'Search: '+search].filter(Boolean).join(' · ')} list={listKey('Bank salary check employees',CHECK_PEOPLE)} columns={CHECK_PEOPLE} count={{shown:list.length,total:data.people.length}} read={()=>({columns:CHECK_PEOPLE,rows:list.map(({person:_,kind:__,...one})=>one)})}/>}
    {list.length?<div className="ba-scroll"><table className="ba-table" data-smart-print="manual" aria-label="Employees to finish before the salary"><thead><tr><th>Sr.</th><th>Employee</th><th>Designation</th><th>Site</th><th>What is wrong</th><th>What to do</th></tr></thead>
      <tbody>{list.slice(0,limit).map((one,index)=><tr key={one.person}><td>{index+1}</td><td><Name row={one} onOpen={onOpen}/></td><td>{one.designation||'—'}</td><td>{one.site}</td><td>{one.wrong}</td><td>{one.todo}</td></tr>)}</tbody></table></div>:<p className="ba-rule">{data.people.length?'Nobody for this choice.':'Nobody. Every bank is ready.'}</p>}
    {list.length>limit&&<div className="ba-row"><button type="button" onClick={()=>setLimit(limit+PAGE)}>Show more ({n(list.length-limit)} left)</button></div>}
    <h3 className="bw-h">Which month goes to the new account</h3>
    <div className="ba-scroll"><table className="ba-table" data-smart-print="off"><thead><tr><th>Salary sheet when the RHR's OTP is entered</th><th>That month's salary goes to</th></tr></thead><tbody>
      <tr><td>Not generated yet</td><td><span className="ba-pill on">New account</span></td></tr>
      <tr><td>Generated and saved, not yet approved by the Director</td><td><span className="ba-pill on">New account</span><small>The saved sheet picks it up; no salary amount changes.</small></td></tr>
      <tr><td>Approved by the Director, or bank file made</td><td><span className="ba-pill off">Old account</span><small>The new account starts from the next month.</small></td></tr></tbody></table></div>
    <p className="ba-quiet">"Bank ready" is the bank HR Pulse gives to Salary Processing: a valid account no. and IFSC on record. An account that is only kept on record is not counted as waiting.</p>
  </>;
}

/* ---- 3. Bank update report ---- */
/* Approved in the month the report is read in: what "Saved this month" of the frozen box opens. */
export const THIS_MONTH='Updated this month';
export const ofStatus=(row:{status:string;approvedAt:string},status:string,readAt:string)=>!status||row.status===status||(status===THIS_MONTH&&row.status==='Updated'&&row.approvedAt.slice(3,10)===readAt.slice(3,10));
const STATUSES=['Updated',THIS_MONTH,"Waiting for RHR's OTP",'OTP sent','Sent back or not saved','No bank on record','Changed outside'];
const REPORT_COLUMNS=columns([['code','Employee ID'],['name','Employee'],['site','Site'],['oldBank','Old bank'],['oldAccount','Old account no.'],['oldIfsc','Old IFSC'],['oldBranch','Old branch'],['newBank','New bank'],['newAccount','New account no.'],['newIfsc','New IFSC'],['newBranch','New branch'],['use','Use'],['reason','Reason'],['passbook','Passbook'],
  ['by','Entered by'],['at','Entered on'],['otpAt','OTP sent on'],['approvedBy','Approved by'],['approvedAt','Approved on'],['status','Status'],['note','Note'],['from','Salary goes to new bank from'],['pulse','In Salary Processing']]);
export const reportLines=(rows:ReportRow[])=>rows.map(row=>Object.fromEntries(REPORT_COLUMNS.map(({key})=>[key,String(row[key as keyof ReportRow]??'')])));
const REPORT_SITES=columns([['site','Site'],['rhr','RHR'],['employees','Employees'],['entered','Bank entered'],['updated','Updated'],['waiting','Waiting for RHR'],['back','Sent back / not saved'],['none','No bank on record'],['percent','Updated % of entered']]);
/* A figure of Step 1 is its statuses: the figure, the Status list and Step 2 read the same ones. */
type Figure='entered'|'updated'|'waiting'|'back'|'none';
const FIGURE_STATUS:Record<Figure,string[]>={entered:['Updated',"Waiting for RHR's OTP",'OTP sent','Sent back or not saved'],updated:['Updated'],waiting:["Waiting for RHR's OTP",'OTP sent'],back:['Sent back or not saved'],none:['No bank on record']};
/* The two figures of more than one status, and the Employees figure, are choices of their own in the Status list. */
const EVERYONE='everyone',GROUPS:[string,string][]=[['entered','Bank entered (all)'],['waiting','Waiting for RHR (all)'],[EVERYONE,'Every employee']];
const choiceOf=(figure:Figure)=>FIGURE_STATUS[figure].length>1?figure:FIGURE_STATUS[figure][0];
const statusFits=(row:ReportRow,choice:string,readAt:string)=>FIGURE_STATUS[choice as Figure]?.includes(row.status)??ofStatus(row,choice,readAt);
type Staff={person:string;code:string;name:string;site:string;designation:string;accountNo:string};
const STAFF_COLUMNS=columns([['code','Employee ID'],['name','Employee'],['site','Site'],['designation','Designation'],['accountNo','Account no. on record'],['update','Bank update']]);
/** The figures of a site: employees, each counted once in a column however many changes they had. */
export function siteFigures(rows:ReportRow[]){
  const of=(...status:string[])=>new Set(rows.filter(row=>status.includes(row.status)).map(row=>row.code)).size;
  const entered=of(...FIGURE_STATUS.entered),updated=of(...FIGURE_STATUS.updated);
  return {entered,updated,waiting:of(...FIGURE_STATUS.waiting),back:of(...FIGURE_STATUS.back),none:of(...FIGURE_STATUS.none),percent:entered?Math.round(updated/entered*100)+'%':'—'};
}
function ReportTab({grant,onOpen,again,pick}:{pick:string;grant:string;onOpen:(person:string)=>void;again:number}){
  const [data,setData]=useState<Report>(),[error,setError]=useState(''),[busy,setBusy]=useState(false),[from,setFrom]=useState(''),[to,setTo]=useState(''),[asked,setAsked]=useState({from:'',to:''}),[site,setSite]=useState(''),[status,setStatus]=useState(pick),[search,setSearch]=useState(''),[limit,setLimit]=useState(PAGE);
  const passbook=usePassbook(grant,setError);
  const load=useCallback(async(dates:{from:string;to:string})=>{setBusy(true);setError('');
    try{const params=new URLSearchParams({report:'1'});if(dates.from)params.set('from',dates.from);if(dates.to)params.set('to',dates.to);setData(await api<Report>(grant,'bank-accounts?'+params,'GET',undefined,90000));setAsked(dates);}
    catch(problem){setError(words(problem,'The report could not be read.'));}finally{setBusy(false);}},[grant]);
  const dates=useRef(asked);dates.current=asked;
  // The names behind the Employees figure are read only when it is pressed, for the site chosen.
  const [staff,setStaff]=useState<Staff[]>(),[staffError,setStaffError]=useState(''),[pressed,setPressed]=useState(0),step2=useRef<HTMLHeadingElement>(null),everyone=status===EVERYONE;
  useEffect(()=>{
    if(!everyone)return;
    let live=true;setStaff(undefined);setStaffError('');
    api<{people:Staff[]}>(grant,'bank-accounts?'+new URLSearchParams({employees:'1',site}),'GET',undefined,60000).then(out=>{if(live)setStaff(out.people);},problem=>{if(live)setStaffError(words(problem,'The employees could not be read.'));});
    return()=>{live=false;};
  },[grant,everyone,site,again]);
  useEffect(()=>{if(pressed)step2.current?.scrollIntoView?.({block:'start',behavior:'smooth'});},[pressed]);
  useEffect(()=>{void load(dates.current);},[load,again]);
  useEffect(()=>setLimit(PAGE),[site,status,search,asked]);
  const rows=data?.rows||[],bySite=useMemo(()=>{const map=new Map<string,ReportRow[]>();for(const row of rows)map.set(row.site,[...(map.get(row.site)||[]),row]);return map;},[rows]);
  const list=useMemo(()=>rows.filter(row=>(!site||row.site===site)&&statusFits(row,status,data?.at||'')&&matchesSmartSearch(search,row.code,row.name,row.site,row.oldBank,row.oldAccount,row.newBank,row.newAccount,row.newBranch,row.reason,row.by,row.approvedBy,row.note)),[rows,site,status,search,data?.at]);
  const staffList=useMemo(()=>{
    const updates=new Map<string,Set<string>>();for(const row of rows)updates.set(row.code,(updates.get(row.code)||new Set()).add(row.status));
    return (staff||[]).map(one=>({...one,update:[...(updates.get(one.code)||[])].join(', ')||'No change entered'})).filter(one=>matchesSmartSearch(search,one.code,one.name,one.site,one.designation,one.accountNo,one.update));
  },[staff,rows,search]);
  if(!data)return error?<p className="ba-note bad" role="alert">{error}</p>:<p className="ba-quiet" role="status">Reading the bank updates…</p>;
  const day=(value:string)=>value.split('-').reverse().join('-'),when=[asked.from&&'entered from '+day(asked.from),asked.to&&'to '+day(asked.to)].filter(Boolean).join(' ')||'All dates';
  const sites=[...data.sites,...[...bySite.keys()].filter(name=>!data.sites.some(one=>one.site===name)).map(name=>({site:name,rhr:'',employees:0}))],lines=sites.map(one=>({...one,...siteFigures(bySite.get(one.site)||[])})),total={site:'Total',rhr:'',employees:lines.reduce((sum,one)=>sum+one.employees,0),...siteFigures(rows)};
  // A figure opens exactly the employees it counts, so a search typed before is emptied. A nought opens nothing.
  const open=(place:string,choice:string)=>{setSite(place);setStatus(choice);setSearch('');setPressed(count=>count+1);};
  const figure=(value:number,label:string,place:string,choice:string)=>value?<button type="button" className="ba-link" aria-label={`${label}, ${place||'all sites'}: ${n(value)}`} aria-pressed={status===choice&&site===place} title="Show these employees in Step 2" onClick={()=>open(place,choice)}>{n(value)}</button>:'0';
  const figures=(one:typeof total,place:string)=><><td>{figure(one.employees,'Employees',place,EVERYONE)}</td>{(['entered','updated','waiting','back','none'] as Figure[]).map(key=><td key={key}>{figure(one[key],REPORT_SITES.find(column=>column.key===key)!.label,place,choiceOf(key))}</td>)}<td>{one.percent}</td></>;
  const heads=new Set(list.map(row=>row.code)).size,statusLabel=GROUPS.find(one=>one[0]===status)?.[1]||status;
  return <>
    <form className="bc-filters" onSubmit={event=>{event.preventDefault();void load({from,to});}}>
      <label className="ba-field">Entered from<input type="date" value={from} max={to||undefined} onChange={event=>setFrom(event.target.value)}/></label>
      <label className="ba-field">Entered to<input type="date" value={to} min={from||undefined} onChange={event=>setTo(event.target.value)}/></label>
      <button type="submit" className="ba-go" disabled={busy}><RefreshCw aria-hidden="true"/>{busy?'Reading…':'Show'}</button>
      {(asked.from||asked.to)&&<button type="button" disabled={busy} onClick={()=>{setFrom('');setTo('');void load({from:'',to:''});}}>All dates</button>}
    </form>
    {error&&<p className="ba-note bad" role="alert">{error}</p>}
    {data.more&&<p className="ba-note">Only the newest {n(data.max)} changes are read. Choose dates to see earlier ones.</p>}
    {!data.pulseRead&&<p className="ba-note">Pulse-II could not be read just now, so "In Salary Processing" is not known. Press Show again in a minute.</p>}
    <h3 className="bw-h">Step 1. Site by site</h3>
    <SmartPrintToolbar title="Bank update report, site by site" subtitle={when} list={listKey('Bank update report sites',REPORT_SITES)} columns={REPORT_SITES} count={{shown:lines.length,total:lines.length}} read={()=>({columns:REPORT_SITES,rows:[...lines,total].map(cells)})}/>
    <div className="ba-scroll"><table className="ba-table" data-smart-print="manual" aria-label="Bank update report, site by site"><thead><tr>{REPORT_SITES.map(one=><th key={one.key}>{one.label}</th>)}</tr></thead>
      <tbody>{lines.map(one=><tr key={one.site} className={one.site===site?'on':undefined}><td><button type="button" className="ba-link" onClick={()=>{setSite(site===one.site&&!status?'':one.site);setStatus('');}}>{one.site}</button></td><td>{one.rhr}</td>{figures(one,one.site)}</tr>)}
        <tr className="ba-total"><td>Total</td><td/>{figures(total,'')}</tr></tbody></table></div>
    <h3 className="bw-h" ref={step2}>Step 2. {status&&!everyone?statusLabel+': employees':'Employees'} of {site||'all sites'} {everyone?staff&&`(${n(staffList.length)})`:heads===list.length?`(${n(list.length)})`:`(${many(heads)}, ${n(list.length)} changes)`}</h3>
    <div className="bc-filters">
      <label className="ba-field bc-grow">Search<input type="search" data-smart-search value={search} placeholder="Employee, ID, bank, account no., reason, entered by" onChange={event=>setSearch(event.target.value)}/></label>
      <label className="ba-field">Site<select value={site} onChange={event=>setSite(event.target.value)}><option value="">All sites</option>{lines.map(one=><option key={one.site}>{one.site}</option>)}</select></label>
      <label className="ba-field">Status<select value={status} onChange={event=>setStatus(event.target.value)}><option value="">All</option>{GROUPS.map(([key,label])=><option key={key} value={key}>{label}</option>)}{STATUSES.map(one=><option key={one}>{one}</option>)}</select></label>
    </div>
    {everyone?staffError?<p className="ba-note bad" role="alert">{staffError}</p>:!staff?<p className="ba-quiet" role="status">Reading the employees…</p>:staffList.length?<>
      <SmartPrintToolbar title="Employees of the bank update report" subtitle={[site||'Every site of the login',search&&'Search: '+search].filter(Boolean).join(' · ')} list={listKey('Bank update report employees',STAFF_COLUMNS)} columns={STAFF_COLUMNS} count={{shown:staffList.length,total:staff.length}} read={()=>({columns:STAFF_COLUMNS,rows:staffList.map(({code,name,site:place,designation,accountNo,update})=>({code,name,site:place,designation,accountNo,update}))})}/>
      <div className="ba-scroll"><table className="ba-table" data-smart-print="manual" aria-label="Employees of the site"><thead><tr>{['Sr.','Employee','Site','Designation','Account no. on record','Bank update'].map(one=><th key={one}>{one}</th>)}</tr></thead>
        <tbody>{staffList.slice(0,limit).map((one,index)=><tr key={one.person}><td>{index+1}</td><td><Name row={one} onOpen={onOpen}/></td><td>{one.site}</td><td>{one.designation||'—'}</td><td className="ba-num">{one.accountNo||<span className="ba-quiet">None on record</span>}</td><td>{one.update}</td></tr>)}</tbody></table></div>
      {staffList.length>limit&&<div className="ba-row"><button type="button" onClick={()=>setLimit(limit+PAGE)}>Show more ({n(staffList.length-limit)} left)</button></div>}</>:<p className="ba-rule">No employee for this choice.</p>:<>
    {list.length>0&&<SmartPrintToolbar title="Bank update report" subtitle={[when,site||'Every site of the login',statusLabel,search&&'Search: '+search].filter(Boolean).join(' · ')} list={listKey('Bank update report',REPORT_COLUMNS)} columns={REPORT_COLUMNS} count={{shown:list.length,total:rows.length}} read={()=>({columns:REPORT_COLUMNS,rows:reportLines(list)})}/>}
    {list.length?<div className="ba-scroll"><table className="ba-table bw-report" data-smart-print="manual" aria-label="Bank update report"><thead><tr>{['Sr.','Employee','Site','Old bank','New bank','Use','Reason','Passbook','Entered by','OTP sent on','Approved by','Status','Salary goes to new bank from','In Salary Processing'].map(one=><th key={one}>{one}</th>)}</tr></thead>
      <tbody>{list.slice(0,limit).map((row,index)=><tr key={row.id}><td>{index+1}</td><td><Name row={row} onOpen={onOpen}/></td><td>{row.site}</td><td><BankCell bank={row.oldBank} account={row.oldAccount} ifsc={row.oldIfsc} branch={row.oldBranch}/></td>
        <td>{row.newBank?<BankCell bank={row.newBank} account={row.newAccount} ifsc={row.newIfsc} branch={row.newBranch}/>:'—'}</td><td>{row.use||'—'}</td><td>{row.reason||'—'}</td>
        <td>{row.file?<button type="button" className="ba-link" disabled={passbook.busy} aria-label={`View the passbook of ${row.name}`} onClick={()=>void passbook.open(row.file!.request?'request='+row.file!.request:`person=${encodeURIComponent(row.file!.person||'')}&file=${row.file!.account}`)}><Eye aria-hidden="true"/>View</button>:row.passbook||'—'}</td>
        <td>{row.by||'—'}<small>{row.at}</small></td><td>{row.otpAt||'—'}</td><td>{row.approvedBy||'—'}<small>{row.approvedAt}</small></td>
        <td><span className={'ba-pill '+(row.status==='Updated'?'on':/^(No|Sent)/.test(row.status)?'bad':'wait')}>{row.status}</span>{row.note&&<small>{row.note}</small>}</td><td>{row.from||'—'}</td><td>{row.pulse==='New bank received'?<span className="ba-pill on">{row.pulse}</span>:row.pulse||'—'}</td></tr>)}</tbody></table></div>:<p className="ba-rule">No employee for this choice.</p>}
    {list.length>limit&&<div className="ba-row"><button type="button" onClick={()=>setLimit(limit+PAGE)}>Show more ({n(list.length-limit)} left)</button></div>}</>}
    <p className="ba-quiet">The dates are the day a bank was entered; employees with no bank are always shown. "Changed outside" is a bank found on Employee Master that was not changed under Bank accounts. The site is the employee's site now. Read at {data.at}.</p>
    {passbook.shown}
  </>;
}

export default function BankUpdates({grant,start='waiting',pick='',onClose}:{grant:string;start?:BankTab;/** What the first tab opens on: a figure of the waiting list, a kind of the check, a status of the report. */pick?:string;onClose:(changed:boolean)=>void}){
  const [tab,setTab]=useState<BankTab>(start),[person,setPerson]=useState(''),[again,setAgain]=useState(0);
  const changed=useRef(false),close=useRef(onClose);close.current=onClose;
  useEffect(()=>{
    if(person)return;   // The employee's own window is on top and has its own Escape.
    const key=(event:KeyboardEvent)=>{if(event.key==='Escape'&&!document.querySelector('.smart-print-backdrop,.sp-menu-popover,.ba-file'))close.current(changed.current);};
    document.addEventListener('keydown',key);return()=>document.removeEventListener('keydown',key);
  },[person]);
  const TABS:[BankTab,string][]=[['waiting','Waiting list and OTP'],['check','Salary check'],['report','Bank update report']];
  return <><div className="ba-shade" onMouseDown={event=>{if(event.target===event.currentTarget)onClose(changed.current);}}>
    <div className="ba-box bc-box" role="dialog" aria-modal="true" aria-label="Bank updates">
      <div className="ba-head"><Banknote aria-hidden="true"/><div><h2>Bank updates</h2><p>New bank accounts of all employees: one OTP from the RHR, the check before salary, and the report</p></div>
        <button type="button" className="ba-close" aria-label="Close bank updates" onClick={()=>onClose(changed.current)}><X aria-hidden="true"/></button></div>
      <div className="ba-tabs" role="tablist">{TABS.map(([key,label])=><button key={key} type="button" role="tab" aria-selected={tab===key} className={tab===key?'on':undefined} onClick={()=>setTab(key)}>{label}</button>)}</div>
      <div className="ba-body">{tab==='waiting'?<WaitingTab pick={start==='waiting'?pick:''} grant={grant} again={again} onOpen={setPerson} onSaved={()=>{changed.current=true;}}/>:tab==='check'?<CheckTab start={start==='check'?pick:''} grant={grant} again={again} onOpen={setPerson}/>:<ReportTab pick={start==='report'?pick:''} grant={grant} again={again} onOpen={setPerson}/>}</div>
    </div>
  </div>
  {person&&<BankAccounts key={person} grant={grant} person={person} onClose={saved=>{setPerson('');if(saved)changed.current=true;setAgain(count=>count+1);}}/>}</>;
}

/** The bank box, frozen at the top of HR Analytics beside the employee form's (OtpPin.tsx): its figures, and the window behind each.
 *  Not drawn for a login that may not open it; a list that could not be read says so and stays. */
export function BankWaitingBox({grant,refresh,onSaved}:{grant:string;refresh:number;onSaved:()=>void}){
  const [rows,setRows]=useState<WaitRow[]|null>(null),[failed,setFailed]=useState(false),[more,setMore]=useState<{none:number;saved:number}|null>(null),[open,setOpen]=useState<{tab:BankTab;pick?:string}|null>(null),[again,setAgain]=useState(0);
  useEffect(()=>{let live=true;
    api<Waiting>(grant,'bank-accounts?waiting=1','GET',undefined,60000).then(out=>{if(!live||!Array.isArray(out?.rows))return;setRows(out.rows);setFailed(false);
      // Heavier than the list, so read after it: the box does not wait for these two.
      api<{none:number;saved:number}>(grant,'bank-accounts?figures=1','GET',undefined,90000).then(two=>{if(live&&typeof two?.none==='number')setMore(two);},()=>{});
    },error=>{if(!live)return;const refused=(error as {status?:number}).status===403;setFailed(!refused);if(refused)setRows(null);});
    return()=>{live=false;};},[grant,refresh,again]);
  if(!rows&&!failed)return null;
  const of=(key:string)=>(rows||[]).filter(FIGURES.find(one=>one[0]===key)![2]).length;
  return <><OtpBox icon={<Banknote aria-hidden="true"/>} title="Bank accounts: waiting for OTP" sub="New bank accounts, not used for salary until the OTP of the RHR" total={rows?rows.length:null} failed={failed} onAgain={()=>setAgain(now=>now+1)} press={()=>setOpen({tab:'waiting'})}
    tiles={[{key:'rhr',label:"Waiting for the RHR's OTP",short:'RHR',n:of('RHR'),press:()=>setOpen({tab:'waiting',pick:'RHR'})},
      {key:'sent',label:'OTP sent, to be entered',short:'OTP sent',n:of('SENT'),tone:'hot',press:()=>setOpen({tab:'waiting',pick:'SENT'})},
      {key:'back',label:'Sent back or not saved',short:'Sent back',n:of('BACK'),tone:'bad',press:()=>setOpen({tab:'waiting',pick:'BACK'})},
      {key:'none',label:'No bank for salary, to be entered',short:'No bank',n:more?more.none:null,tone:'warn',press:()=>setOpen({tab:'check',pick:'none'})},
      {key:'saved',label:'Saved in Employee Master this month',short:'Saved',n:more?more.saved:null,press:()=>setOpen({tab:'report',pick:THIS_MONTH})}]}
    acts={<><button type="button" onClick={()=>setOpen({tab:'waiting'})}>Open the list</button><button type="button" className="ow-more" onClick={()=>setOpen({tab:'check'})}>Salary check</button><button type="button" className="ow-more" onClick={()=>setOpen({tab:'report'})}>Bank update report</button></>}/>
    {open&&createPortal(<div className="dash"><BankUpdates grant={grant} start={open.tab} pick={open.pick} onClose={changed=>{setOpen(null);setAgain(now=>now+1);if(changed)onSaved();}}/></div>,document.body)}</>;
}

import {Fragment,useEffect,useState,type ReactNode} from 'react';
import {ChevronDown,ChevronLeft,ChevronUp,RefreshCw} from 'lucide-react';
import {api} from './api';
import type {ListSpec} from './Dashboard';
import UpdateProgress from './UpdateProgress';
import PersonFormWaiting,{SharedDrafts} from './PersonFormWaiting';
import {BankWaitingBox} from './BankUpdates';
import './driver-master.css';

/* Serial No. 1, "Driver Master Details", at the very top of HR Analytics (owner, 21 Dec 2026: "create serial number 1 at
   the dashboard at the top, upon clicking that serial number, it should show that report. Otherwise, the dashboard should
   be as it is"). Closed until it is clicked; nothing is read before that. Two reports, one below the other, each site-wise,
   a click on a site showing its categories (Volvo Driver, Tipper Driver, Excavator Operator …), a click on a number the
   names: A, where the data came from; B, employees left and added, month on month, from the saved salary sheets.
   The server (server/driver-master.mjs) sends small counted lines, site × category; this file adds them up.
   22–23 Dec 2026, the owner on the mockup: "MIS HR enrolled + Excel import in HR + Excel to MIS HR updated = Total
   employees", and no Drivers / Not drivers split (a click on a site shows its categories, Volvo Driver, Dozer …). An
   Excel person moves to Excel to MIS HR updated only by the employee form with the RHR's OTP, from 22-12-2026. */
export type Cell={site:string;group:string;category:string;[figure:string]:string|number};
type Master={asOf:string;cells:Cell[];updatedRead?:boolean;completeRead?:boolean;statusRead?:boolean};
type Change={asOf:string;month:string;months:{key:string;label:string}[];beforeLabel:string;afterLabel:string;payroll:boolean;sites:{site:string;state:string;before:boolean}[];cells:Cell[]};
export type Figure={key:string;label:ReactNode;tone?:string;hint?:string;of:(cells:Cell[])=>number|null;spec:ListSpec|null;none?:string};
type Open=(spec:ListSpec)=>void;

const ALL=['software','excel','updated'];
const GROUPS=['Drivers','Operators','Helpers','Other staff'];
export const NAMES={software:'MIS HR enrolled',excel:'Excel import in HR',updated:'Excel to MIS HR updated'} as const;
/* 29 Dec 2026 (owner: "the 100% completed form should appear in different columns, and the another who are only partially filled but
   got approved … in different column"): the approved, in two columns that add up to Excel to MIS HR updated. */
export const FILL={complete:'Updated · 100% complete',partly:'Updated · partly filled (approved by OTP)'} as const;
const EVERYBODY:ListSpec={k:'driverMaster',from:'excel'};
export const say=(value:number)=>value.toLocaleString('en-IN');
export const add=(cells:Cell[],...keys:string[])=>cells.reduce((total,cell)=>total+keys.reduce((sum,key)=>sum+(Number(cell[key])||0),0),0);
const isList=(value:unknown)=>Boolean(value)&&(Array.isArray((value as {cells?:unknown}).cells)||Array.isArray((value as {sites?:unknown}).sites));

/** One table of either report: sites, or the categories of one site under their kind of work. */
export function Counted({cells,sites,figures,place,setPlace,open,empty}:{cells:Cell[];sites:string[];figures:Figure[];place:string;setPlace:(site:string)=>void;open:Open;empty:string}){
  const here=place?cells.filter(cell=>cell.site===place):cells;
  const figure=(one:Figure,rows:Cell[],more:ListSpec)=>{
    const value=one.of(rows);
    if(value===null)return <span className="dm-wait">{one.none||'waiting'}</span>;
    return value&&one.spec?<button type="button" className={'dash-num '+(one.tone||'')} title={one.hint||'Click for the names'} onClick={()=>open({...one.spec!,...more})}>{say(value)}</button>:<span className={value?'':'dash-zero'}>{say(value)}</span>;
  };
  const cellsOf=(rows:Cell[],more:ListSpec)=>figures.map(one=><td key={one.key} className="num">{figure(one,rows,more)}</td>);
  const lines=place?GROUPS.map(group=>({group,rows:here.filter(cell=>cell.group===group)})).filter(one=>one.rows.length):[];
  const total=(rows:Cell[])=>Math.max(...figures.map(one=>one.of(rows)||0));
  return <>
    {place&&<div className="dm-trail"><button type="button" className="dash-link" onClick={()=>setPlace('')}><ChevronLeft aria-hidden="true"/>All sites</button><span>/</span><b>{place}</b></div>}
    {!here.length&&!(!place&&sites.length)?<p className="dash-empty">{empty}</p>:<div className="dash-scroll"><table className="dash-table dm-table">
      <thead><tr>{!place&&<th className="num">Sr.</th>}<th>{place?'Category':'Site'}</th>{figures.map(one=><th key={one.key} className="num">{one.label}</th>)}</tr></thead>
      <tbody>{place?lines.map(({group,rows})=><Fragment key={group}>
          <tr className="dm-group"><td>{group}</td>{cellsOf(rows,{place,group})}</tr>
          {[...rows].sort((a,b)=>total([b])-total([a])||a.category.localeCompare(b.category)).map(row=><tr key={row.category}><td className="dm-category">{row.category}</td>{cellsOf([row],{place,group,category:row.category})}</tr>)}
        </Fragment>)
        :sites.map((site,index)=><tr key={site}><td className="num">{index+1}</td><td><button type="button" className="dash-link" title="Click for the categories of this site" onClick={()=>setPlace(site)}>{site}</button></td>{cellsOf(cells.filter(cell=>cell.site===site),{place:site})}</tr>)}</tbody>
      <tfoot><tr>{!place&&<td/>}<td>Total</td>{cellsOf(here,place?{place}:{})}</tr></tfoot>
    </table></div>}
  </>;
}

export function useReport<T>(grant:string,path:string,refresh:number){
  const [data,setData]=useState<T|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(true);
  useEffect(()=>{
    let active=true;setBusy(true);
    api<T>(grant,path,'GET',undefined,90000).then(answer=>{if(!active)return;if(isList(answer)){setData(answer);setError('');}else setError('This report could not be read. Press Refresh in a minute.');})
      .catch(problem=>{if(active)setError((problem as Error).message);}).finally(()=>{if(active)setBusy(false);});
    return()=>{active=false;};
  },[grant,path,refresh]);
  return {data,error,busy};
}

/** A · Employees and where their data came from. */
function Sources({grant,refresh,open,kept}:{grant:string;refresh:number;open:Open;kept:number}){
  const {data,error,busy}=useReport<Master>(grant,'dashboard?tab=driver-master',refresh),[place,setPlace]=useState(''),[progress,setProgress]=useState<ListSpec>(EVERYBODY);
  // An Excel import in HR figure opens Update progress here on the page (who has updated, and what); every other figure opens its names.
  const openHere:Open=one=>one.k==='driverMaster'&&one.from==='excel'?setProgress(one):open(one);
  const cells=data?.cells||[],spec:ListSpec={k:'driverMaster'};
  const total=add(cells,...ALL),software=add(cells,'software'),updated=add(cells,'updated'),read=data?.updatedRead!==false,status=data?.statusRead===true,split=read&&data?.completeRead!==false;
  const narrowed=Object.keys(progress).some(key=>key!=='k'&&key!=='from'&&progress[key]);
  return <section className="dm-report" aria-label="Employees and where their data came from">
    <h3><b data-smart-print-skip="">A</b>Employees and where their data came from<small role="status">{busy?'Reading…':data?`as of ${data.asOf}`:''}</small></h3>
    {error&&<p role="alert" className="error">{error}</p>}
    {data&&<>
      <div className="dm-sum"><div><strong>{say(software)}</strong>{NAMES.software}</div><i>+</i><div><strong>{say(total-software-updated)}</strong>{NAMES.excel}</div><i>+</i><div className="dm-pair" role="group" aria-label={NAMES.updated}><span>{NAMES.updated} (approved by the RHR's OTP): {read?say(updated):'not read'}</span>
        <div><div className="dm-new"><strong>{split?say(add(cells,'complete')):'not read'}</strong>100% complete</div><div className="dm-part"><strong>{split?say(add(cells,'partly')):'not read'}</strong>Partly filled, approved</div></div></div><i>=</i><div><strong>{say(total)}</strong>Total employees</div></div>
      <Counted cells={cells} sites={[...new Set(cells.map(cell=>cell.site))].sort()} place={place} setPlace={setPlace} open={openHere} empty="Nobody of this kind is at this site." figures={[
        {key:'software',label:NAMES.software,of:rows=>add(rows,'software'),spec:{...spec,from:'software'}},
        {key:'excel',label:NAMES.excel,hint:'Click for the update progress: who has updated, and what',of:rows=>add(rows,'excel'),spec:{...spec,from:'excel'}},
        {key:'complete',label:FILL.complete,tone:'good',none:'not read',hint:'Click for the names: approved by OTP, nothing mandatory missing',of:rows=>split?add(rows,'complete'):null,spec:{...spec,from:'updated',fill:'complete'}},
        {key:'partly',label:FILL.partly,tone:'warn',none:'not read',hint:'Click for the names and what is still missing',of:rows=>split?add(rows,'partly'):null,spec:{...spec,from:'updated',fill:'partly'}},
        {key:'total',label:'Total employees',of:rows=>add(rows,...ALL),spec},
        {key:'leave',label:'On leave (31+ days absent)',tone:'warn',none:'not read',hint:'Click for the names: absent 31 days or more in a row',of:rows=>status?add(rows,'leave'):null,spec:{...spec,status:'Leave'}},
        {key:'inactive',label:'Inactive (90+ days absent)',tone:'bad',none:'not read',hint:'Click for the names: absent 90 days or more in a row',of:rows=>status?add(rows,'inactive'):null,spec:{...spec,status:'Inactive'}}]}/>
      {/* Step 1 of Update progress is always open here (owner, 29 Dec 2026). Waiting for OTP stands frozen at
          the top of this serial number (owner, 31 Dec 2026; OtpPin.tsx); the drafts of the site stay under Step 1. */}
      <UpdateProgress key={JSON.stringify(progress)} grant={grant} refresh={refresh} spec={progress} open={open} onClose={narrowed?()=>setProgress(EVERYBODY):undefined}
        after={<SharedDrafts grant={grant} refresh={refresh+kept} open={open}/>}/>
      {read&&!split&&<p className="dash-not-read">The scans of the employee form could not be read just now, so the approved employees are not split into 100% complete and partly filled. Press Refresh in a minute.</p>}
      {!read&&<p className="dash-not-read">Who was moved by the form could not be read just now, so those people are still counted under {NAMES.excel}. Press Refresh in a minute.</p>}
      <p className="dash-note">Active employees of the Employee Master, each counted once, each in one column only: {NAMES.software} + {NAMES.excel} + {NAMES.updated} = Total employees. {NAMES.software}: a joining form of HR Pulse, also when an Excel line has the same number. {NAMES.excel}: imported from Excel and not moved yet; its figure opens the update progress: who has updated at each site, what was updated and what is still missing. {NAMES.updated}, in two columns that add up to it: 100% complete (nothing mandatory missing on record today: the mandatory boxes, the scans and photo, and the licence of a driver or operator) and partly filled (approved by the OTP, mandatory details still missing; press the figure for the names and what is missing). An employee moves between the two by itself as the record changes, and never back to {NAMES.excel}. Both are imported from Excel and saved with the employee form after the OTPs (the Site HR's for a change filled by the site's HR team, then the RHR's), from 22-12-2026; the move is for good. Changes made before 22-12-2026, and Employee Master › Edit, are kept but do not move anybody. A change still waiting for an OTP is not saved yet. A click on a site shows its categories. On leave and Inactive are the automatic Employee Status, counted inside the total and shown only: absent 31 days or more in a row is On leave, 90 days or more is Inactive; office staff are always Working, and a driver or operator whose site has no trip card days saved in HR Pulse is Not known and counted in neither. The Status of the Employee Master is not changed by it.</p>
    </>}
  </section>;
}

/** B · Employees left and added, month on month. */
function LeftAdded({grant,refresh,open}:{grant:string;refresh:number;open:Open}){
  const [month,setMonth]=useState(''),[place,setPlace]=useState('');
  const {data,error,busy}=useReport<Change>(grant,'dashboard?tab=left-added&month='+month,refresh);
  const cells=data?.cells||[],states=new Map((data?.sites||[]).map(one=>[one.site,one.state])),of=data?.month||'';
  const sites=[...new Set([...(data?.sites||[]).filter(one=>one.before).map(one=>one.site),...cells.map(cell=>cell.site)])].sort();
  const waiting=sites.filter(site=>states.get(site)==='waiting'),unread=sites.filter(site=>states.get(site)==='unread');
  // A figure that needs the later month's sheets is "waiting" until every site it adds up has them (an office has no sheet: none).
  const compared=(key:string)=>(rows:Cell[])=>(rows.length?[...new Set(rows.map(row=>row.site))]:place?[place]:sites).every(site=>['ready','none'].includes(states.get(site)||''))?add(rows,key):null;
  const figure=(key:string,label:string,tone='',late=false):Figure=>({key,label,tone,of:late?compared(key):rows=>add(rows,key),spec:{k:'leftAdded',what:key,of}});
  const moved=add(cells,'movedIn','movedOut')>0;
  const paid=data?.payroll;
  return <section className="dm-report" aria-label="Employees left and added">
    <h3><b data-smart-print-skip="">B</b>Employees left and added<small role="status">{busy?'Reading the salary sheets…':data?`as of ${data.asOf}`:''}</small>
      {data&&<label>Months<select value={data.month} onChange={event=>setMonth(event.target.value)}>{data.months.map(one=><option key={one.key} value={one.key}>{one.label}</option>)}</select></label>}</h3>
    {error&&<p role="alert" className="error">{error}</p>}
    {data&&<>
      {!paid&&<p className="dash-not-read">Payroll Management is not assigned to your login, so who was paid is not shown. Left and added are from the Employee Master.</p>}
      {paid&&waiting.length>0&&<p className="dash-not-read">{data.afterLabel} salary sheets are not all saved for {waiting.length===sites.length?'any site':waiting.join(', ')}. Until they are, left and added there are the leaving and joining dates of the Employee Master.</p>}
      {unread.length>0&&<p className="dash-not-read">The salary sheets of {unread.join(', ')} could not be read from Pulse-II just now. Press Refresh in a minute.</p>}
      <Counted cells={cells} sites={sites} place={place} setPlace={setPlace} open={open} empty="Nobody left or was added here." figures={[
        ...(paid?[figure('before','Paid '+data.beforeLabel),figure('after','Paid '+data.afterLabel,'',true)]:[]),
        figure('left','Employee left','bad'),...(paid?[figure('leave','Employee on leave','warn',true),figure('check','To be checked','',true)]:[]),
        ...(paid&&moved?[figure('movedOut','Moved out'),figure('movedIn','Moved in')]:[]),figure('added','Employee added','good')]}/>
      {paid&&<p className="dash-note">Paid means on the saved salary sheet with paid days or an amount to pay, whether or not the sheet is approved yet. Paid {data.beforeLabel} − left − on leave − to be checked{moved?' − moved out + moved in':''} + added = Paid {data.afterLabel}. "To be checked": not paid, and neither leave nor leaving is recorded, so HR has to say which.</p>}
    </>}
  </section>;
}

/** kept: goes up when the page is read again or a form was opened and closed; the frozen boxes and the drafts are read again then. */
export default function DriverMaster({grant,open,kept=0}:{grant:string;open:Open;kept?:number}){
  const [shown,setShown]=useState(false),[refresh,setRefresh]=useState(0),again=()=>setRefresh(value=>value+1);
  return <section className={'dm'+(shown?' on':'')} aria-label="Serial No. 1, Driver Master Details">
    <div className="dm-head">
      <button type="button" className="dm-open" aria-expanded={shown} onClick={()=>setShown(value=>!value)}><span className="dm-no">1</span><span className="dm-name"><b>Driver Master Details</b><small>Site-wise employees, where their data came from, and who left or was added</small></span><span className="dm-go">{shown?<>Close<ChevronUp aria-hidden="true"/></>:<>Open<ChevronDown aria-hidden="true"/></>}</span></button>
      {shown&&<button type="button" className="dm-refresh" onClick={again}><RefreshCw aria-hidden="true"/>Refresh</button>}
    </div>
    {shown&&<div className="dm-body">
      <PersonFormWaiting grant={grant} refresh={refresh+kept} open={open} onSaved={again} bank={<BankWaitingBox grant={grant} refresh={refresh+kept} onSaved={again}/>}/>
      <Sources grant={grant} refresh={refresh} open={open} kept={kept}/><LeftAdded grant={grant} refresh={refresh} open={open}/></div>}
  </section>;
}

import {Fragment,useEffect,useState,type ReactNode} from 'react';
import {ChevronDown,ChevronLeft,ChevronUp,RefreshCw} from 'lucide-react';
import {api} from './api';
import type {ListSpec} from './Dashboard';
import UpdateProgress from './UpdateProgress';
import PersonFormWaiting from './PersonFormWaiting';
import './driver-master.css';

/* Serial No. 1, "Driver Master Details", at the very top of HR Analytics (owner, 21 Dec 2026: "create serial number 1 at
   the dashboard at the top, upon clicking that serial number, it should show that report. Otherwise, the dashboard should
   be as it is"). Closed until it is clicked; nothing is read before that. Two reports, one below the other, each site-wise,
   a click on a site showing its categories (Volvo Driver, Tipper Driver, Excavator Operator …), a click on a number the
   names: A, where the data came from; B, employees left and added, month on month, from the saved salary sheets.
   The server (server/driver-master.mjs) sends small counted lines, site × category; this file adds them up. */
export type Cell={site:string;group:string;category:string;[figure:string]:string|number};
type Master={asOf:string;cells:Cell[];updatedRead?:boolean};
type Change={asOf:string;month:string;months:{key:string;label:string}[];beforeLabel:string;afterLabel:string;payroll:boolean;sites:{site:string;state:string;before:boolean}[];cells:Cell[]};
export type Figure={key:string;label:ReactNode;tone?:string;hint?:string;of:(cells:Cell[])=>number|null;spec:ListSpec|null;none?:string};
type Open=(spec:ListSpec)=>void;

const ALL=['software','excel','updated'];
const GROUPS=['Drivers','Operators','Helpers','Other staff'];
const SHOW=[['','All employees'],['yes','Drivers'],['no','Not drivers']] as const;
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
function Sources({grant,refresh,open,again}:{grant:string;refresh:number;open:Open;again:()=>void}){
  const {data,error,busy}=useReport<Master>(grant,'dashboard?tab=driver-master',refresh),[place,setPlace]=useState(''),[drivers,setDrivers]=useState(''),[progress,setProgress]=useState<ListSpec|null>(null);
  // An Imported from Excel figure opens Update progress here on the page (who has updated, and what); every other figure opens its names.
  const openHere:Open=one=>one.k==='driverMaster'&&one.from==='excel'?setProgress(one):open(one);
  const all=data?.cells||[],mine=(cells:Cell[],which:string)=>cells.filter(cell=>!which||(which==='yes')===(cell.group==='Drivers'));
  const cells=mine(all,drivers),spec:ListSpec={k:'driverMaster',...(drivers?{drivers}:{})};
  const total=add(cells,...ALL),software=add(cells,'software'),updated=add(cells,'updated'),read=data?.updatedRead!==false,word=drivers==='yes'?'drivers':drivers==='no'?'not drivers':'employees';
  const split:Figure[]=drivers||place?[]:[{key:'drivers',label:'Drivers',of:rows=>add(mine(rows,'yes'),...ALL),spec:{k:'driverMaster',drivers:'yes'}},{key:'others',label:'Not drivers',of:rows=>add(mine(rows,'no'),...ALL),spec:{k:'driverMaster',drivers:'no'}}];
  return <section className="dm-report" aria-label="Employees and where their data came from">
    <h3><b data-smart-print-skip="">A</b>Employees and where their data came from<small role="status">{busy?'Reading…':data?`as of ${data.asOf}`:''}</small></h3>
    {error&&<p role="alert" className="error">{error}</p>}
    {data&&<>
      <div className="dm-cards">{([['','Total employees'],['yes','Total drivers'],['no','Total not drivers']] as const).map(([which,label])=><div key={label}><strong>{say(add(mine(all,which),...ALL))}</strong>{label}</div>)}</div>
      <div className="dm-sum"><div><strong>{say(total)}</strong>Total {word}</div><i>−</i><div><strong>{say(software)}</strong>Joined from software</div><i>−</i><div className="dm-new"><strong>{read?say(updated):'not read'}</strong>Updated in software</div><i>=</i><div><strong>{say(total-software-updated)}</strong>Imported from Excel</div></div>
      <div className="dm-pick" role="group" aria-label="Whom to show">{SHOW.map(([value,label])=><button key={label} type="button" aria-pressed={drivers===value} onClick={()=>setDrivers(value)}>{label}</button>)}</div>
      <Counted cells={cells} sites={[...new Set(all.map(cell=>cell.site))].sort()} place={place} setPlace={setPlace} open={openHere} empty="Nobody of this kind is at this site." figures={[
        {key:'total',label:<>Total {word}</>,of:rows=>add(rows,...ALL),spec},...split,
        {key:'software',label:'Joined from software',of:rows=>add(rows,'software'),spec:{...spec,from:'software'}},
        {key:'updated',label:'Updated in software',tone:'good',none:'not read',of:rows=>read?add(rows,'updated'):null,spec:{...spec,from:'updated'}},
        {key:'excel',label:'Imported from Excel',hint:'Click for the update progress: who has updated, and what',of:rows=>add(rows,'excel'),spec:{...spec,from:'excel'}}]}/>
      <PersonFormWaiting grant={grant} refresh={refresh} open={open} onSaved={again}/>
      {progress&&<UpdateProgress key={JSON.stringify(progress)} grant={grant} refresh={refresh} spec={progress} open={open} onClose={()=>setProgress(null)}/>}
      {!read&&<p className="dash-not-read">Who was updated in the software could not be read just now, so those people are still counted under Imported from Excel. Press Refresh in a minute.</p>}
      <p className="dash-note">Active employees of the Employee Master, each counted once. A person with a joining form of HR Pulse counts as joined from software, also when an Excel line has the same number. A driver is anyone with "driver" in the designation or category; operators are not drivers. Each employee is in one column only: Joined from software + Updated in software + Imported from Excel = Total. Updated in software: imported from Excel, every detail of the form on the person's card is now on record (Designation, UAN, PAN, Bank name, IFSC, Branch, Account no., Reference type and name, and for drivers, operators and helpers the VT certificate no. and VTC valid upto), and it was saved on a screen of HR Pulse from 21-12-2026, 16:00 (that form after the RHR's OTP, Employee Master › Edit, Update licence); an Excel upload alone does not count. A change of the form that still waits for the RHR's OTP is not saved yet: the person stays under Imported from Excel. Imported from Excel: everybody else imported; its figure opens the update progress: who has updated at each site, what was updated and what is still missing.</p>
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

export default function DriverMaster({grant,open}:{grant:string;open:Open}){
  const [shown,setShown]=useState(false),[refresh,setRefresh]=useState(0);
  return <section className={'dm'+(shown?' on':'')} aria-label="Serial No. 1, Driver Master Details">
    <div className="dm-head">
      <button type="button" className="dm-open" aria-expanded={shown} onClick={()=>setShown(value=>!value)}><span className="dm-no">1</span><span className="dm-name"><b>Driver Master Details</b><small>Site-wise employees, where their data came from, and who left or was added</small></span><span className="dm-go">{shown?<>Close<ChevronUp aria-hidden="true"/></>:<>Open<ChevronDown aria-hidden="true"/></>}</span></button>
      {shown&&<button type="button" className="dm-refresh" onClick={()=>setRefresh(value=>value+1)}><RefreshCw aria-hidden="true"/>Refresh</button>}
    </div>
    {shown&&<div className="dm-body"><Sources grant={grant} refresh={refresh} open={open} again={()=>setRefresh(value=>value+1)}/><LeftAdded grant={grant} refresh={refresh} open={open}/></div>}
  </section>;
}

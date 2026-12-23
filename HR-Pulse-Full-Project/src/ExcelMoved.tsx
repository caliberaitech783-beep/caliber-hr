import {useState} from 'react';
import {ChevronDown,ChevronLeft,ChevronUp,RefreshCw} from 'lucide-react';
import type {ListSpec} from './Dashboard';
import {useReport,say} from './DriverMaster';
import './driver-master.css';

/* Serial No. 2, "Excel to MIS HR, day-wise", under Serial No. 1 of HR Analytics (owner, 22 Dec 2026, on the mockup:
   "I need one more day-wise repo … upon clicking the site … day-wise category-wise from imported from Excel to AI …
   percentage option"; "the total done in a day should be marked in a different color … upon clicking helper 1 … show
   its name and what all data has been updated. Complete drill down"; "i need this photo report date wise and site
   wise for all sites"). Closed, and nothing read, until it is clicked.
   Every Excel person moved to Excel to MIS HR updated (the employee form saved with the RHR's OTP, from 22-12-2026),
   on the day of the move: all sites (day × site), or one site (day × category); Count or % of the people who came
   from Excel there. A figure opens the employees; an employee opens what the form changed, before and after.
   The server (server/driver-master.mjs, tab excel-moved) sends counted lines, day × site × category. */
type Cell={day:string;site:string;group:string;category:string;n:number};
type Total={site:string;category:string;n:number};
type Moved={asOf:string;read:boolean;from:string;today:string;cells:Cell[];totals:Total[];sites:string[];excel?:number};
type Open=(spec:ListSpec)=>void;

const showDay=(day:string)=>`${day.slice(8,10)}-${day.slice(5,7)}-${day.slice(0,4)}`;
/** Every India day from the first to today, newest first. */
export function daysOf(from:string,today:string){
  const out:string[]=[];
  for(let at=Date.parse(from+'T00:00:00Z'),end=Date.parse((today||from)+'T00:00:00Z');at<=end&&out.length<400;at+=86_400_000)out.unshift(new Date(at).toISOString().slice(0,10));
  return out;
}
const sum=(rows:{n:number}[])=>rows.reduce((total,row)=>total+row.n,0);
const pct=(n:number,of:number)=>of?(Math.round(n*1000/of)/10).toLocaleString('en-IN',{minimumFractionDigits:1})+'%':'—';

function Matrix({data,place,setPlace,open,percent}:{data:Moved;place:string;setPlace:(site:string)=>void;open:Open;percent:boolean}){
  const here=place?data.cells.filter(cell=>cell.site===place):data.cells,totals=place?data.totals.filter(one=>one.site===place):data.totals;
  const columns=place?[...new Set([...totals.map(one=>one.category),...here.map(cell=>cell.category)])].sort((a,b)=>sum(here.filter(c=>c.category===b))-sum(here.filter(c=>c.category===a))||a.localeCompare(b)):data.sites;
  const colOf=(cell:Cell|Total)=>place?cell.category:cell.site;
  const ofColumn=(column:string)=>sum(totals.filter(one=>colOf(one)===column)),all=sum(totals);
  const days=daysOf(data.from,data.today);
  const spec=(more:ListSpec):ListSpec=>({k:'excelMoved',...(place?{place}:{}),...more});
  const columnSpec=(column:string):ListSpec=>place?{category:column}:{place:column};
    /* Every figure opens its employees, a 0 too (owner, 23 Dec 2026: "give drilldown option upon click on date 23 … 0 now and then
     when it will become 1 then it should show details"): a 0 opens the list saying nobody moved, the date opens the day. */
  const figure=(n:number,of:number,more:ListSpec,label:string)=><button type="button" className={n?'dash-num':'dash-num dash-zero'} aria-label={label} title="Click for the employees" onClick={()=>open(spec(more))}>{percent?(n?pct(n,of):'—'):say(n)}</button>;
  return <div className="dash-scroll"><table className="dash-table dm-table em-table">
    <thead><tr><th>Date</th>{columns.map(column=><th key={column} className="num">{place?column:<button type="button" className="dash-link" title="Click for the categories of this site, day-wise" onClick={()=>setPlace(column)}>{column}</button>}</th>)}<th className="num em-day">Day total</th></tr></thead>
    <tbody>{days.map(day=>{const mine=here.filter(cell=>cell.day===day);return <tr key={day}><td><button type="button" className="dash-link" aria-label={`${showDay(day)}: every employee moved that day`} title="Click for the employees moved this day" onClick={()=>open(spec({day}))}>{showDay(day)}</button></td>
      {columns.map(column=><td key={column} className="num">{figure(sum(mine.filter(cell=>colOf(cell)===column)),ofColumn(column),{day,...columnSpec(column)},`${showDay(day)} ${column}`)}</td>)}
      <td className="num em-day">{figure(sum(mine),all,{day},`${showDay(day)} day total`)}</td></tr>;})}</tbody>
    <tfoot><tr><td>Total</td>{columns.map(column=><td key={column} className="num">{figure(sum(here.filter(cell=>colOf(cell)===column)),ofColumn(column),columnSpec(column),`Total ${column}`)}</td>)}
      <td className="num em-day">{figure(sum(here),all,{},'Total moved')}</td></tr>
      <tr className="em-left"><td>From Excel</td>{columns.map(column=><td key={column} className="num">{say(ofColumn(column))}</td>)}<td className="num em-day">{say(all)}</td></tr></tfoot>
  </table></div>;
}

export default function ExcelMoved({grant,open}:{grant:string;open:Open}){
  const [shown,setShown]=useState(false),[refresh,setRefresh]=useState(0);
  return <section className={'dm'+(shown?' on':'')} aria-label="Serial No. 2, Excel to MIS HR, day-wise">
    <div className="dm-head">
      <button type="button" className="dm-open" aria-expanded={shown} onClick={()=>setShown(value=>!value)}><span className="dm-no">2</span><span className="dm-name"><b>Excel to MIS HR, day-wise</b><small>Employees moved from Excel import in HR by the form and the OTPs, day by day, site-wise and category-wise</small></span><span className="dm-go">{shown?<>Close<ChevronUp aria-hidden="true"/></>:<>Open<ChevronDown aria-hidden="true"/></>}</span></button>
      {shown&&<button type="button" className="dm-refresh" onClick={()=>setRefresh(value=>value+1)}><RefreshCw aria-hidden="true"/>Refresh</button>}
    </div>
    {shown&&<div className="dm-body"><Report grant={grant} refresh={refresh} open={open}/></div>}
  </section>;
}

function Report({grant,refresh,open}:{grant:string;refresh:number;open:Open}){
  const {data,error,busy}=useReport<Moved>(grant,'dashboard?tab=excel-moved',refresh),[place,setPlace]=useState(''),[percent,setPercent]=useState(false);
  const moved=data?sum(data.cells):0;
  return <section className="dm-report" aria-label="Excel to MIS HR, day-wise">
    <h3>Excel to MIS HR updated, day by day<small role="status">{busy?'Reading…':data?`as of ${data.asOf}`:''}</small></h3>
    {error&&<p role="alert" className="error">{error}</p>}
    {data&&!data.read&&<p className="dash-not-read">Who was moved by the form could not be read from the Audit Trail just now. Press Refresh in a minute.</p>}
    {data?.read&&<>
      <div className="dm-sum"><div><strong>{say(moved)}</strong>Moved since {showDay(data.from)}</div><div><strong>{say(sum(data.totals))}</strong>Came from Excel</div><div className="dm-new"><strong>{pct(moved,sum(data.totals))}</strong>Moved so far</div></div>
      <div className="dm-pick" role="group" aria-label="Count or percentage">{([[false,'Count'],[true,'%']] as const).map(([value,label])=><button key={label} type="button" aria-pressed={percent===value} onClick={()=>setPercent(value)}>{label}</button>)}</div>
      {place&&<div className="dm-trail"><button type="button" className="dash-link" onClick={()=>setPlace('')}><ChevronLeft aria-hidden="true"/>All sites</button><span>/</span><b>{place}</b><span>· category-wise</span></div>}
      <Matrix data={data} place={place} setPlace={setPlace} open={open} percent={percent}/>
      <p className="dash-note">Each employee is counted once, on the day the employee form was first saved with the RHR's OTP (after the Site HR's OTP when the site's HR team filled it), from {showDay(data.from)}; the move is for good. Changes made before {showDay(data.from)} are kept and are not counted. % is of everybody who came from Excel at that site{place?' in that category':''}. The purple column is the day's total. A site's name opens its categories day-wise; a figure opens the employees; an employee opens what the form changed, before and after.</p>
    </>}
  </section>;
}

import {useState} from 'react';
import {ChevronDown,ChevronUp,RefreshCw} from 'lucide-react';
import type {ListSpec} from './Dashboard';
import {Counted,add,say,useReport,type Cell,type Figure} from './DriverMaster';
import LicenceWaiting from './LicenceWaiting';
import ParivahanList from './ParivahanList';
import './driver-master.css';

/* Serial No. 4, "License Compliance – Category Wise", at the top of HR Analytics under Serial No. 1 (owner, 21 Dec 2026:
   "site-wise, category-wise, drill down till the end … the persons whose driver license is getting expired", in the last
   6 months, 3 months, 1 month and 15 days; "we can put the date on our own, 6 months, 5 months … 1 month, and also give
   custom date"; "the license which have been expired should also show separately"; "I want it as serial number 4").
   Closed until it is clicked. Site-wise; a site opens its categories; a number opens the names. Each person is in one
   bucket only, so the buckets add up to the total. From DL Valid Upto of the Employee Master (server/licence-compliance.mjs). */
type Column={key:string;label:string};
type Report={asOf:string;today:string;period:{kind:string;months?:number;from?:string;to?:string;label:string;fromLabel:string;toLabel:string};columns:Column[];cells:Cell[]};
type Open=(spec:ListSpec)=>void;

const PERIODS=[['','Standard'],['1','1 month'],['2','2 months'],['3','3 months'],['4','4 months'],['5','5 months'],['6','6 months'],['custom','Custom date']] as const;
const TONE:Record<string,string>={expired:'bad',d15:'bad',m1:'warn',due:'warn',none:'warn',valid:'good',later:'good'};
const SHOW=[['','All'],['yes','Drivers'],['no','Operators and others']] as const;

function Report({grant,refresh,open}:{grant:string;refresh:number;open:Open}){
  const [period,setPeriod]=useState(''),[from,setFrom]=useState(''),[to,setTo]=useState(''),[asked,setAsked]=useState({from:'',to:''});
  const [place,setPlace]=useState(''),[drivers,setDrivers]=useState('');
  const custom=period==='custom'&&asked.from&&asked.to&&asked.from<=asked.to;
  const query=period==='custom'?(custom?`&period=custom&from=${asked.from}&to=${asked.to}`:''):period?`&period=${period}`:'';
  const {data,error,busy}=useReport<Report>(grant,'dashboard?tab=licence-compliance'+query,refresh);
  const all=data?.cells||[],cells=all.filter(cell=>!drivers||(drivers==='yes')===(cell.group==='Drivers'));
  const columns=data?.columns||[],keys=columns.map(one=>one.key);
  const base:ListSpec={k:'licenceCompliance',...(query?Object.fromEntries(new URLSearchParams(query.slice(1))):{}),...(drivers?{drivers}:{})};
  const total=add(cells,...keys),of=(key:string)=>add(cells,key);
  const soon=data?.period.kind==='standard'?add(cells,'d15','m1'):of('due');
  const figures:Figure[]=[{key:'total',label:'Total',of:rows=>add(rows,...keys),spec:base},
    ...columns.map(one=>({key:one.key,label:one.label,tone:TONE[one.key],of:(rows:Cell[])=>add(rows,one.key),spec:{...base,what:one.key}}))];
  const heading=!data?'':data.period.kind==='standard'?'Standard buckets':`${data.period.label?data.period.label+': ':''}${data.period.fromLabel} to ${data.period.toLabel}`;
  return <section className="dm-report" aria-label="Driving licences, site-wise and category-wise">
    <h3><b data-smart-print-skip="">DL</b>Driving licences, site-wise and category-wise<small role="status">{busy?'Reading…':data?`${heading} · as of ${data.asOf}`:''}</small></h3>
    <div className="dm-pick" role="group" aria-label="Period">{PERIODS.map(([value,label])=><button key={label} type="button" aria-pressed={period===value} onClick={()=>setPeriod(value)}>{label}</button>)}</div>
    {period==='custom'&&<form className="lc-custom" onSubmit={event=>{event.preventDefault();setAsked({from,to});}}>
      <label>From<input type="date" value={from} onChange={event=>setFrom(event.target.value)} required/></label>
      <label>To<input type="date" value={to} min={from||undefined} onChange={event=>setTo(event.target.value)} required/></label>
      <button type="submit" disabled={!from||!to||from>to}>Show</button>
      {!custom&&<span className="dash-note">Choose both dates and press Show. Until then the standard buckets are shown.</span>}
    </form>}
    {error&&<p role="alert" className="error">{error}</p>}
    {data&&<>
      <div className="dm-cards lc-cards">
        <div><strong>{say(total)}</strong>Total licences</div>
        <div className="lc-bad"><strong>{say(of('expired'))}</strong>Expired</div>
        <div className="lc-warn"><strong>{say(soon)}</strong>{data.period.kind==='standard'?'Expiring within 1 month':'Due in the period'}</div>
        <div><strong>{say(of('none'))}</strong>DL date not entered</div>
      </div>
      <div className="dm-pick" role="group" aria-label="Whom to show">{SHOW.map(([value,label])=><button key={label} type="button" aria-pressed={drivers===value} onClick={()=>setDrivers(value)}>{label}</button>)}</div>
      <Counted cells={cells} sites={[...new Set(all.map(cell=>cell.site))].sort()} place={place} setPlace={setPlace} open={open} empty="Nobody of this kind is at this site." figures={figures}/>
      <p className="dash-note">Active drivers and operators of the Employee Master, and anybody else with a DL date, each in one bucket only, so the buckets add up to the total. Dates are from DL Valid Upto; to renew a licence, open its list and press Update licence (saved after the RHR's OTP, one by one or many together from the waiting list above); to correct anything else, edit the employee in Employee Master. Expired is always shown on its own. {data.period.kind==='standard'?'Within 15 days, 16 days to 1 month, 1 to 3 months and 3 to 6 months are counted from today.':'Due in the period is a licence that expires between the two dates.'}</p>
    </>}
  </section>;
}

export default function LicenceCompliance({grant,open}:{grant:string;open:Open}){
  const [shown,setShown]=useState(false),[refresh,setRefresh]=useState(0);
  return <section className={'dm'+(shown?' on':'')} aria-label="Serial No. 4, License Compliance – Category Wise">
    <div className="dm-head">
      <button type="button" className="dm-open" aria-expanded={shown} onClick={()=>setShown(value=>!value)}><span className="dm-no">4</span><span className="dm-name"><b>License Compliance – Category Wise</b><small>Site-wise and category-wise driving licences: expired, and expiring in 15 days, 1, 3 or 6 months, or between your own dates</small></span><span className="dm-go">{shown?<>Close<ChevronUp aria-hidden="true"/></>:<>Open<ChevronDown aria-hidden="true"/></>}</span></button>
      {shown&&<button type="button" className="dm-refresh" onClick={()=>setRefresh(value=>value+1)}><RefreshCw aria-hidden="true"/>Refresh</button>}
    </div>
    {shown&&<div className="dm-body"><LicenceWaiting grant={grant} refresh={refresh} open={open} onSaved={()=>setRefresh(value=>value+1)}/><ParivahanList grant={grant} refresh={refresh} open={open}/><Report grant={grant} refresh={refresh} open={open}/></div>}
  </section>;
}

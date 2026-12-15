import {useCallback,useEffect,useState} from 'react';
import {ChevronRight,RefreshCw} from 'lucide-react';
import {api} from './api';
import {BoardTable,Drill,Part,Spark,Tap,show,type Item,type ListSpec,type Open,type Section} from './Dashboard';
import './dashboard.css';
import './hr-analytics.css';

/* HR Analytics (owner, 15 Dec 2026: "cretae the HR analatics, show preview", then "Yes, build it" to the clickable
   preview docs/HR-Analytics-Preview.html). Reports › HR Analytics: how headcount, joining and leaving, absence, leave,
   cost, hiring and the Employee Master's completeness have moved month by month, where the Dashboard shows today.
   The server (server/hr-analytics.mjs) works every figure out; this page draws the parts it is given, with the
   Dashboard's cards and its drill panel (a click on any figure opens its list, then the person or the request). */
export const ANALYTICS_TABS=[['overview','Overview'],['workforce','Workforce mix'],['attrition','Attrition & retention'],['attendance','Attendance'],
  ['leave','Leave & OD'],['cost','Pay & cost'],['hiring','Hiring funnel'],['quality','Data health']] as const;
const KINDS=[['all','Everyone'],['driving','Drivers & operators'],['others','Other staff']] as const;
const SERIES=['var(--dash-s1)','var(--dash-s2)','var(--dash-s3)','var(--dash-s4)'];

type Series={name:string;values:number[];lists?:ListSpec[]};
type GridRow={label:string;cells:(number|null)[];lists?:ListSpec[]};
type AnalyticsSection=Section&{labels?:string[];unit?:string;low?:string;high?:string;lines?:Series[]};
type Page={tab?:string;asOf?:string;period?:{months:number;label:string};kind?:string;sites?:{id:string;name:string}[];hero?:Item[];sections?:AnalyticsSection[]};

const withUnit=(value:number,unit?:string)=>unit==='₹'?'₹ '+Math.round(value).toLocaleString('en-IN'):show(value)+(unit||'');
/** Round steps for an axis that starts at nought. */
function ticksOf(top:number){
  if(top<=0)return [0];
  const rough=top/4,power=10**Math.floor(Math.log10(rough)),step=[1,2,2.5,5,10].map(one=>one*power).find(one=>one>=rough)||power*10;
  const ticks=[];for(let value=0;value<=top+step*0.001;value+=step)ticks.push(Math.round(value*100)/100);
  if(ticks[ticks.length-1]<top)ticks.push(ticks[ticks.length-1]+step);
  return ticks;
}

/* A line for each series, month by month. Every point is a button opening its list; the same figures can be shown
   as a table. The series are named in a legend and at the end of each line, so colour is never the only sign. */
function Trend({section,open}:{section:AnalyticsSection;open:Open}){
  const [asTable,setAsTable]=useState(false);
  const labels=section.labels||[],lines=(section.series||[]) as unknown as Series[],unit=section.unit;
  if(!lines.length||!labels.length)return <p className="dash-empty">{section.empty||'Nothing to show.'}</p>;
  const largest=Math.max(0,...lines.flatMap(line=>line.values)),ticks=ticksOf(largest),top=ticks[ticks.length-1]||1;
  const width=640,height=230,left=46,right=lines.length>1?96:24,up=14,down=34;
  const x=(index:number)=>left+(labels.length===1?0:index*(width-left-right)/(labels.length-1)),y=(value:number)=>up+(1-value/top)*(height-up-down);
  const every=Math.max(1,Math.ceil(labels.length/8));
  const ends=lines.map(line=>y(line.values[line.values.length-1]||0)),apart=lines.length>1&&ends.every((one,index)=>ends.every((other,place)=>place===index||Math.abs(one-other)>=16));
  const toggle=<button type="button" className="ha-toggle" aria-pressed={asTable} onClick={()=>setAsTable(value=>!value)}>{asTable?'Show the chart':'Show as a table'}</button>;
  if(asTable)return <>{toggle}<BoardTable section={{type:'table',title:'',columns:[{key:'month',label:'Month'},...lines.map((line,index)=>({key:'s'+index,label:line.name,num:true}))],
    rows:labels.map((label,row)=>({month:label,...Object.fromEntries(lines.map((line,index)=>[`s${index}`,withUnit(line.values[row]||0,unit)])),
      lists:Object.fromEntries(lines.map((line,index)=>[`s${index}`,line.lists?.[row]]).filter(([,spec])=>spec))}))}} open={open}/></>;
  return <>{toggle}
    {lines.length>1&&<div className="dash-key">{lines.map((line,index)=><span key={line.name}><i style={{background:SERIES[index%4]}}/>{line.name}</span>)}</div>}
    <svg className="ha-trend" viewBox={`0 0 ${width} ${height}`} role="img" aria-label={section.title}>
      {ticks.map(tick=><g key={tick}><line x1={left} x2={width-right} y1={y(tick)} y2={y(tick)} className="grid"/><text x={left-8} y={y(tick)+4} textAnchor="end" className="axis">{withUnit(tick,unit)}</text></g>)}
      {labels.map((label,index)=>(labels.length-1-index)%every===0?<text key={label} x={x(index)} y={height-12} textAnchor="middle" className="axis">{label}</text>:null)}
      {lines.map((line,index)=><g key={line.name}>
        <polyline points={line.values.map((value,place)=>`${x(place)},${y(value)}`).join(' ')} fill="none" stroke={SERIES[index%4]} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round"/>
        {apart&&<text x={x(labels.length-1)+10} y={y(line.values[line.values.length-1]||0)+4} className="end">{line.name}</text>}
        {line.values.map((value,place)=>{const spec=line.lists?.[place],tip=`${labels[place]} · ${line.name}: ${withUnit(value,unit)}`;
          return spec&&value?<circle key={place} cx={x(place)} cy={y(value)} r="5" fill={SERIES[index%4]} stroke="#fff" strokeWidth="2" className="dash-tap" role="button" tabIndex={0} aria-label={tip}
            onClick={()=>open(spec)} onKeyDown={event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();open(spec);}}}><title>{tip}</title></circle>
            :<circle key={place} cx={x(place)} cy={y(value)} r="3.5" fill={SERIES[index%4]} stroke="#fff" strokeWidth="2"><title>{tip}</title></circle>;})}
      </g>)}
    </svg></>;
}

/* Rows and columns, one colour darker for a larger share. The figure is written in every box. */
function Grid({section,open}:{section:AnalyticsSection;open:Open}){
  const rows=(section.rows||[]) as unknown as GridRow[],columns=(section.columns||[]) as string[],unit=section.unit||'';
  if(!rows.length)return <p className="dash-empty">{section.empty||'Nothing to show.'}</p>;
  const figures=rows.flatMap(row=>row.cells.filter((cell):cell is number=>cell!==null)),least=figures.length?Math.min(...figures):0,largest=figures.length?Math.max(...figures):1;
  const shade=(value:number)=>{const strength=0.08+(value-least)/((largest-least)||1)*0.82;return {background:`rgba(106,76,226,${strength.toFixed(2)})`,color:strength>0.5?'#fff':'#1f1830'};};
  return <><div className="dash-key ha-ramp"><span>{section.low||'less'} · {show(least)}{unit}</span><i/><span>{show(largest)}{unit} · {section.high||'more'}</span></div>
    <div className="dash-scroll"><table className="ha-grid" data-smart-print="off"><thead><tr><th/>{columns.map(column=><th key={column} scope="col">{column}</th>)}</tr></thead>
      <tbody>{rows.map(row=><tr key={row.label}><th scope="row">{row.label}</th>{row.cells.map((cell,index)=>{const tip=`${row.label} · ${columns[index]}: ${cell===null?'nothing yet':show(cell)+unit}`,spec=row.lists?.[index];
        return <td key={index}>{cell===null?<span className="none" title={tip}>—</span>:spec&&cell?<button type="button" style={shade(cell)} title={tip} aria-label={tip} onClick={()=>open(spec)}>{show(cell)}{unit}</button>
          :<span style={shade(cell)} title={tip}>{show(cell)}{unit}</span>}</td>;})}</tr>)}</tbody></table></div></>;
}

function AnalyticsPart({section,open}:{section:AnalyticsSection;open:Open}){
  if(section.type!=='trend'&&section.type!=='grid')return <Part section={section} open={open}/>;
  return <section className={'dash-card dash-'+(section.width||'full')}>{section.title&&<h2>{section.title}</h2>}
    {section.type==='trend'?<Trend section={section} open={open}/>:<Grid section={section} open={open}/>}{section.note&&<p className="dash-note">{section.note}</p>}</section>;
}

export default function HrAnalytics({grant}:{grant:string}){
  const [tab,setTab]=useState<string>('overview'),[months,setMonths]=useState('12'),[kind,setKind]=useState('all'),[site,setSite]=useState(''),[refresh,setRefresh]=useState(0);
  const [page,setPage]=useState<Page|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false),[open,setOpen]=useState<ListSpec|null>(null);
  useEffect(()=>{
    let active=true;setBusy(true);
    api<Page>(grant,`hr-analytics?tab=${tab}&months=${months}&kind=${kind}&site=${encodeURIComponent(site)}`,'GET',undefined,45000)
      .then(answer=>{if(!active)return;setPage({...(answer||{}),tab,sections:Array.isArray(answer?.sections)?answer.sections:[]});setError('');})
      .catch(problem=>{if(active){setError((problem as Error).message);setPage(null);}})
      .finally(()=>{if(active)setBusy(false);});
    return()=>{active=false;};
  },[grant,tab,months,kind,site,refresh]);
  const close=useCallback(()=>setOpen(null),[]);
  /* The band and the site list stay as last read while another tab is being read. */
  const [last,setLast]=useState<{hero:Item[];sites:{id:string;name:string}[]}>({hero:[],sites:[]});
  useEffect(()=>{if(page?.hero)setLast({hero:page.hero,sites:page.sites||[]});},[page]);
  const shown=page?.tab===tab?page:null,sections=shown?.sections||[],hero=shown?.hero||last.hero,sites=shown?.sites||last.sites;
  const label=ANALYTICS_TABS.find(([key])=>key===tab)?.[1]||'HR Analytics';
  return <div className="dash ha">
    <div className="dash-hero">
      <div className="dash-herotop">
        <span className="asof" role="status">{busy?'Reading…':shown?.period?`${shown.period.label} · whole months · as of ${shown.asOf}`:''}</span>
        {sites.length>1&&<label>Site<select value={site} onChange={event=>setSite(event.target.value)}><option value="">All my sites</option>{sites.map(one=><option key={one.id} value={one.id}>{one.name}</option>)}</select></label>}
        <label>Kind of work<select value={kind} onChange={event=>setKind(event.target.value)}>{KINDS.map(([value,name])=><option key={value} value={value}>{name}</option>)}</select></label>
        <label>Period<select value={months} onChange={event=>setMonths(event.target.value)}>{['12','6','3'].map(value=><option key={value} value={value}>Last {value} months</option>)}</select></label>
        <button type="button" onClick={()=>setRefresh(value=>value+1)} disabled={busy}><RefreshCw aria-hidden="true"/>Refresh</button>
      </div>
      {hero.length>0&&<div className="dash-hstats">{hero.map(item=><Tap key={item.label} list={item.value==='—'||item.value===0?undefined:item.list} open={spec=>setOpen(spec)} className="dash-hstat">
        <span className="l"><span>{item.label}</span>{item.list&&<ChevronRight aria-hidden="true"/>}</span><strong>{show(item.value)}</strong><span className="s"><span className="pill">{item.note}</span>{item.spark&&<Spark values={item.spark}/>}</span></Tap>)}</div>}
    </div>
    <div className="dash-tabs" role="group" aria-label="HR Analytics views">
      {ANALYTICS_TABS.map(([key,name])=><button key={key} type="button" className={tab===key?'selected':''} aria-pressed={tab===key} onClick={()=>setTab(key)}>{name}</button>)}
    </div>
    {error&&<p role="alert" className="error">{error}</p>}
    <div className={'dash-grid'+(busy?' busy':'')}>{sections.map((section,index)=><AnalyticsPart key={tab+index} section={section} open={spec=>setOpen(spec)}/>)}</div>
    {open&&<Drill key={JSON.stringify(open)} grant={grant} first={open} from={`HR Analytics · ${label}`} month="" site={site} close={close}/>}
  </div>;
}

import {useCallback,useEffect,useMemo,useState,type ReactNode} from 'react';
import {AlertTriangle,ArrowLeft,CalendarDays,ChevronRight,Clock,Download,FileText,Fingerprint,IndianRupee,Package,RefreshCw,TrendingUp,Users,X} from 'lucide-react';
import {api} from './api';
import {Approvals} from './Modules';
import WorkingNow from './WorkingNow';
import {downloadExcel} from './excelFiles';
import {SortableHeader,useTableSort} from './sorting/SortableHeader';
import './dashboard.css';

/* Dashboard (owner, 14 Dec 2026). Asked whether the Dashboard was Pulse-II's, he was shown that only the Payroll
   Dashboard was (a frame) and that the other views were a few counts; he asked for one "where i can bee able to see
   very much detailed information", was shown a ten-tab preview and said "Build as shown", then "i want in HR not in
   pulse II". So these ten tabs replace the seven old views and the framed Payroll Dashboard on this page. Every tab
   is worked out by HR Pulse's server (server/dashboard.mjs) and this file only draws the parts it is given.
   The same day, of the first release: "this is not looking cool at all make it very good and give drill down
   everywhere so taht i can see the detail view"; shown a second preview: "Yes, build it". So: a band on top with the
   four headline figures, counts on the tab buttons, cards with a coloured edge, charts, and a panel that slides in
   from the right for whatever is clicked: the figure split by site and kind of work, its list, one person's card,
   one request with the steps of its approval, with a trail to step back. The Payroll tab is read from Pulse-II by
   the server as the person working; nothing of Pulse-II is shown in a frame here. Working now stays under the tabs. */
export const DASHBOARD_TABS=[['overview','Overview'],['people','People'],['attendance','Attendance'],['leave','Leave & Requests'],['payroll','Payroll'],
  ['approvals','Approvals'],['documents','Documents'],['hiring','Hiring & Training'],['mess-assets','Mess & Assets'],['system','System']] as const;
export type DashboardView=typeof DASHBOARD_TABS[number][1];
export const dashboardTabs:readonly DashboardView[]=DASHBOARD_TABS.map(([,label])=>label);
/** The tabs a login is offered: Payroll with Payroll Management, System for a login at Admin level (the server decides again). */
export const dashboardTabsFor=(payroll:boolean,system:boolean):DashboardView[]=>dashboardTabs.filter(label=>(label!=='Payroll'||payroll)&&(label!=='System'||system));
export const DASHBOARD_REFRESH_MS=5*60_000;

type Cell=string|number|null|undefined;
export type ListSpec=Record<string,string>;
export type Item={label:string;value?:Cell;note?:string;tone?:string;list?:ListSpec;text?:string;sub?:string;n?:number;unit?:string;ring?:number;spark?:number[]};
type Column={key:string;label:string;num?:boolean};
type Row={[key:string]:unknown;list?:ListSpec;lists?:Record<string,ListSpec>;open?:ListSpec;tone?:string;label?:string;site?:string;cells?:(number|null)[];values?:number[]};
export type Section={type:string;title?:string;note?:string;width?:string;empty?:string;items?:Item[];columns?:(Column|string)[];rows?:Row[];series?:string[];center?:string;bar?:string;
  total?:Record<string,Cell>|null;totalLists?:Record<string,ListSpec>;days?:string[];cell?:ListSpec;toneKey?:string;text?:string;kept?:boolean;drill?:[string,string][]};
type Badge={n:number;tone?:string};
type Board={tab?:string;asOf?:string;month?:string;months?:{key:string;label:string}[];sites?:{id:string;name:string}[];site?:string;hero?:Item[];badges?:Record<string,Badge>;sections?:Section[]};
type DetailSection={title:string;note?:string;empty?:string;toneKey?:string;items?:Item[];columns?:Column[];rows?:Row[]};
type Detail={name:string;sub?:string;hint?:string;chips?:{text:string;tone?:string}[];sections?:DetailSection[];timeline?:{label:string;note?:string;state:string}[];timelineNote?:string;links?:{label:string;open:ListSpec}[]};
type Listing={title:string;columns:Column[];rows:Row[];total:number;note?:string;breakups?:{title:string;items:Item[]}[];detail?:Detail};
export type Open=(spec:ListSpec)=>void;

export const show=(value:unknown):string=>value===null||value===undefined?'':typeof value==='number'?value.toLocaleString('en-IN'):String(value);
/* What a heading sorts by: a rupee figure and a percentage as numbers, a date written 14-12-2026 as its day. */
function sortValue(value:unknown){
  if(typeof value!=='string')return value??'';
  if(/^₹/.test(value))return Number(value.replace(/[^0-9.-]/g,''))||0;
  if(/^\d+(\.\d+)?%$/.test(value))return Number(value.slice(0,-1));
  const day=value.match(/^(\d{2})-(\d{2})-(\d{4})(.*)$/);
  return day?`${day[3]}-${day[2]}-${day[1]}${day[4]}`:value;
}
const SERIES=['var(--dash-s1)','var(--dash-s2)','var(--dash-s3)','var(--dash-s4)'];
const widthOf=(section:Section)=>'dash-'+(section.width||(['list','meter','steps','alerts','bars','columns','donut'].includes(section.type)?'half':'full'));
function iconFor(label:string){
  const text=label.toLowerCase();
  const Icon=/₹|pay|salary|gross|loan|sheet|roster locked/.test(text)?IndianRupee:/biometric|machine|punch/.test(text)?Fingerprint:/document|licen|vt cert|medical|uan|bank|detail|missing/.test(text)?FileText
    :/leave|od |od$|out duty|away|comp off|holiday|gate/.test(text)?CalendarDays:/approval|waiting|decid|older|trial/.test(text)?Clock:/asset|mess/.test(text)?Package:/employee|people|joined|left|active|master|login/.test(text)?Users:TrendingUp;
  return <span className="dash-ico"><Icon aria-hidden="true"/></span>;
}
const Chip=({tone,children}:{tone?:string;children:ReactNode})=><span className={'dash-chip '+(tone||'plain')}>{children}</span>;
export function Spark({values}:{values:number[]}){
  if(values.length<2)return null;
  const top=Math.max(...values),low=Math.min(...values),y=(value:number)=>26-(value-low)/((top-low)||1)*22,x=(index:number)=>index*(84/(values.length-1));
  return <svg className="dash-spark" width="88" height="30" viewBox="-2 0 90 30" aria-hidden="true"><polyline points={values.map((value,index)=>`${x(index)},${y(value)}`).join(' ')} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/><circle cx={84} cy={y(values[values.length-1])} r="3.5" fill="currentColor"/></svg>;
}
function Ring({percent,size=44}:{percent:number;size?:number}){
  const radius=size/2-6,round=2*Math.PI*radius;
  return <svg className="dash-ring" width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true"><circle cx={size/2} cy={size/2} r={radius} fill="none" stroke="#efeaf7" strokeWidth="6"/>
    <circle cx={size/2} cy={size/2} r={radius} fill="none" stroke="var(--dash-brand2)" strokeWidth="6" strokeLinecap="round" strokeDasharray={`${round*Math.min(percent,100)/100} ${round}`} transform={`rotate(-90 ${size/2} ${size/2})`}/>
    <text x="50%" y="55%" textAnchor="middle" fontSize={size/4} fontWeight="700" fill="#1f1830">{percent}%</text></svg>;
}
/* A thing that opens its detail is a button; the same thing with nothing behind it is plain. */
/* A nought has nothing behind it, so it is not offered as a click. */
const behind=(item:Item)=>item.value===0||item.value==='0'||item.value==='—'?undefined:item.list;
export function Tap({list,open,className,title,children}:{list?:ListSpec;open:Open;className:string;title?:string;children:ReactNode}){
  return list?<button type="button" className={className+' dash-tap'} title={title||'Click for the detail'} onClick={()=>open(list)}>{children}</button>:<div className={className} title={title}>{children}</div>;
}

export function BoardTable({section,open}:{section:Section|DetailSection;open:Open}){
  const columns=(section.columns||[]) as Column[],rows=section.rows||[],bar='bar' in section?section.bar:undefined,total='total' in section?section.total:null,totalLists='totalLists' in section?section.totalLists:undefined;
  const {sorted,sort,onSort}=useTableSort(rows,(row,key)=>sortValue(row[key]));
  const longest=bar?Math.max(1,...rows.map(row=>Number(row[bar])||0)):1;
  if(!rows.length)return <p className="dash-empty">{section.empty||'Nothing to show.'}</p>;
  const cell=(row:Row,column:Column,index:number)=>{
    const value=show(row[column.key]),spec=row.lists?.[column.key]||(index===0?row.list||row.open:undefined);
    const inner=column.key===section.toneKey&&row.tone&&value!==''?<Chip tone={row.tone}>{value}</Chip>:value;
    const body=spec&&value!==''&&value!=='0'?<button type="button" className={index===0?'dash-link':'dash-num'} title="Click for the detail" onClick={()=>open(spec)}>{inner}</button>:<span className={value==='0'?'dash-zero':''}>{inner}</span>;
    return column.key===bar?<span className="dash-cellbar">{body}<i style={{width:Math.round((Number(row[column.key])||0)/longest*110)+'px'}}/></span>:body;
  };
  return <div className="dash-scroll"><table className="dash-table"><thead><tr>{columns.map(column=><SortableHeader key={column.key} className={column.num&&column.key!==bar?'num':''} label={column.label} sortKey={column.key} sort={sort} onSort={onSort}/>)}</tr></thead>
    <tbody>{sorted.map((row,index)=><tr key={index}>{columns.map((column,place)=><td key={column.key} className={column.num&&column.key!==bar?'num':''}>{cell(row,column,place)}</td>)}</tr>)}</tbody>
    {total&&<tfoot><tr>{columns.map(column=>{const value=show(total[column.key]),spec=totalLists?.[column.key];
      return <td key={column.key} className={column.num&&column.key!==bar?'num':''}>{spec&&value!==''&&value!=='0'?<button type="button" className="dash-num" title="Click for the detail" onClick={()=>open(spec)}>{value}</button>:value}</td>;})}</tr></tfoot>}
  </table></div>;
}

function Bars({items,open}:{items:Item[];open:Open}){
  const largest=Math.max(1,...items.map(item=>Number(item.value)||0));
  return <div className="dash-hbar">{items.map(item=><Tap key={item.label} list={behind(item)} open={open} className="dash-hrow"><span className="t" title={item.label}>{item.label}</span><span className="b"><i style={{width:Math.max((Number(item.value)||0)/largest*100,1.5)+'%'}}/></span><b className={item.tone||''}>{show(item.value)}</b></Tap>)}</div>;
}

function DonutInsight({items}:{items:Item[]}){
  const total=items.reduce((sum,item)=>sum+(Number(item.value)||0),0);
  if(!total)return null;
  const operational=items.filter(item=>['Drivers','Operators','Helpers'].includes(item.label)).reduce((sum,item)=>sum+(Number(item.value)||0),0);
  const largest=items.reduce((best,item)=>(Number(item.value)||0)>(Number(best.value)||0)?item:best,items[0]);
  const operationalShare=Math.round(operational/total*100),largestShare=Math.round((Number(largest.value)||0)/total*100);
  return <div className="dash-donut-insight" aria-label="Workforce insight">
    <span className="eyebrow">Workforce insight</span>
    <div className="dash-mixlead"><strong>{operationalShare}%</strong><span>in operational roles<small>Drivers, operators and helpers</small></span></div>
    <div className="dash-mixbar" aria-label={`${show(operational)} of ${show(total)} active employees are in operational roles`}><i style={{width:operationalShare+'%'}}/></div>
    <div className="dash-mixfacts"><span><small>Operational roles</small><b>{show(operational)}</b></span><span><small>Largest group</small><b>{largest.label} · {largestShare}%</b></span></div>
  </div>;
}

export function Part({section,open}:{section:Section;open:Open}){
  const items=section.items||[];
  if(section.type==='tiles')return <div className="dash-kpis">{items.map(item=><Tap key={item.label} list={behind(item)} open={open} className={'dash-kpi '+(item.tone||'')}>
    {behind(item)&&<ChevronRight className="go" aria-hidden="true"/>}<span className="top">{iconFor(item.label)}<span>{item.label}</span></span>
    <strong>{show(item.value)}{typeof item.ring==='number'&&<Ring percent={item.ring}/>}</strong><small className={item.tone||''}>{item.note}</small></Tap>)}</div>;
  if(section.type==='missing'&&section.kept===false)return <div className="dash-notkept"><b>{section.title}: not kept in HR Pulse.</b> {section.text}</div>;
  const inside=()=>{
    if(section.type==='table')return <BoardTable section={section} open={open}/>;
    if(section.type==='missing')return <p className="dash-not-read">{section.text}</p>;
    if(section.type==='heat'){
      const rows=section.rows||[];
      if(!rows.length)return <p className="dash-empty">{section.empty||'Nothing to show.'}</p>;
      const shade=(value:number)=>value>=90?'h4':value>=80?'h3':value>=70?'h2':'h1';
      return <><div className="dash-key"><span><i className="h1"/>under 70%</span><span><i className="h2"/>70 to 79</span><span><i className="h3"/>80 to 89</span><span><i className="h4"/>90 and above</span></div>
        <div className="dash-scroll"><table className="dash-heat" data-smart-print="off"><thead><tr><th>Site</th>{((section.columns||[]) as string[]).map(day=><th key={day}>{day}</th>)}</tr></thead>
        <tbody>{rows.map(row=><tr key={row.label}><th>{row.label}</th>{(row.cells||[]).map((cell,index)=><td key={index}>{cell===null?null:section.cell&&row.site&&section.days?.[index]?<button type="button" className={shade(cell)} title={`${row.label}, day ${(section.columns as string[])[index]}: ${cell}% present`} onClick={()=>open({...section.cell!,site:row.site!,day:section.days![index]})}>{cell}</button>
          :<span className={shade(cell)} title={`${row.label}, day ${(section.columns as string[])[index]}: ${cell}% present`}>{cell}</span>}</td>)}</tr>)}</tbody></table></div></>;
    }
    if(section.type==='columns'){
      const rows=section.rows||[],series=section.series||[],largest=Math.max(1,...rows.flatMap(row=>row.values||[]));
      return <><div className="dash-key">{series.map((name,index)=><span key={name}><i style={{background:SERIES[index]}}/>{name}</span>)}</div>
        <div className="dash-cols">{rows.map(row=><div className="col" key={row.label}><div className="pair">{(row.values||[]).map((value,index)=>{
          const spec=(row.lists as unknown as ListSpec[]|undefined)?.[index],style={height:Math.max(value/largest*100,1)+'%',background:SERIES[index]},tip=`${row.label} · ${series[index]}: ${show(value)}`;
          return spec&&value?<button type="button" key={index} className="bar" style={style} title={tip} aria-label={tip} onClick={()=>open(spec)}/>:<span key={index} className="bar" style={style} title={tip}/>;})}</div></div>)}</div>
        <div className="dash-collabels">{rows.map(row=><span key={row.label}>{row.label}</span>)}</div></>;
    }
    if(!items.length)return <p className="dash-empty">{section.empty||'Nothing to show.'}</p>;
    if(section.type==='donut'){
      const whole=items.reduce((sum,item)=>sum+(Number(item.value)||0),0)||1,radius=62,round=2*Math.PI*radius;let from=0;
      return <div className="dash-donut"><svg width="160" height="160" viewBox="0 0 160 160" role="img" aria-label={section.title}>{items.map((item,index)=>{
        const length=(Number(item.value)||0)/whole*round,arc=<circle key={item.label} cx="80" cy="80" r={radius} fill="none" stroke={SERIES[index%4]} strokeWidth="22" strokeDasharray={`${Math.max(length-2,0)} ${round}`} strokeDashoffset={-from} transform="rotate(-90 80 80)"
          className={item.list?'dash-tap':''} onClick={item.list?()=>open(item.list!):undefined}><title>{`${item.label}: ${show(item.value)} (${Math.round((Number(item.value)||0)/whole*100)}%)`}</title></circle>;from+=length;return arc;})}
        <text x="80" y="76" textAnchor="middle" fontSize="24" fontWeight="700" fill="#1f1830">{show(items.reduce((sum,item)=>sum+(Number(item.value)||0),0))}</text><text x="80" y="95" textAnchor="middle" fontSize="11.5" fill="#6b6480">{section.center||'total'}</text></svg>
        <div className="dash-legend">{items.map((item,index)=><Tap key={item.label} list={behind(item)} open={open} className="row"><i style={{background:SERIES[index%4]}}/><span>{item.label}</span><b>{show(item.value)}</b><span className="p">{Math.round((Number(item.value)||0)/whole*100)}%</span></Tap>)}</div></div>;
    }
    if(section.type==='meter')return <Bars items={items} open={open}/>;
    if(section.type==='list')return <ul className="dash-list">{items.map(item=><li key={item.label}><span>{item.label}{item.note&&<small>{item.note}</small>}</span>
      {item.list&&item.value!=='—'&&item.value!==0?<button type="button" className={'dash-num '+(item.tone||'')} title="Click for the detail" onClick={()=>open(item.list!)}>{show(item.value)}</button>:<b className={item.tone||''}>{show(item.value)}</b>}</li>)}</ul>;
    if(section.type==='bars'){
      const largest=Math.max(1,...items.map(item=>Number(item.value)||0));
      return <><div className="dash-cols">{items.map((item,index)=>{const style={height:Math.max((Number(item.value)||0)/largest*100,1)+'%',background:'var(--dash-brand2)'},tip=`${item.label}: ${show(item.value)}`,spec=behind(item);
        return <div className="col" key={index}><div className="pair">{spec?<button type="button" className="bar" style={style} title={tip} aria-label={tip} onClick={()=>open(spec)}/>:<span className="bar" style={style} title={tip}/>}</div></div>;})}</div>
        <div className="dash-collabels">{items.map((item,index)=><span key={index}>{item.label}</span>)}</div></>;
    }
    if(section.type==='steps'){
      const largest=Math.max(1,...items.map(item=>Number(item.value)||0));
      return <div className="dash-funnel">{items.map(item=><Tap key={item.label} list={behind(item)} open={open} className={'dash-fstep '+(item.tone||'')}><b>{show(item.value)}</b><span>{item.label}</span><div className="meter"><i style={{width:(Number(item.value)||0)/largest*100+'%'}}/></div></Tap>)}</div>;
    }
    if(section.type==='alerts')return <div className="dash-alerts">{items.map((item,index)=><Tap key={index} list={item.list} open={open} className={'dash-alert '+(item.tone||'')}>
      <span className="n">{typeof item.n==='number'?show(item.n):<AlertTriangle aria-hidden="true"/>}{item.unit&&<small>{item.unit}</small>}</span><span><b>{item.text}</b>{item.sub&&<small>{item.sub}</small>}</span>{item.list&&<ChevronRight className="go" aria-hidden="true"/>}</Tap>)}</div>;
    return null;
  };
  return <section className={'dash-card '+widthOf(section)+(section.type==='donut'?' dash-donut-card':'')}>{section.title&&<h2>{section.title}</h2>}{inside()}{section.note&&<p className="dash-note">{section.note}</p>}{section.type==='donut'&&<DonutInsight items={items}/>}</section>;
}

/* One employee or one request, as the server describes it. */
function DetailView({detail,open}:{detail:Detail;open:Open}){
  return <>
    {(detail.sections||[]).map(section=><div className="dash-psec" key={section.title}><h4>{section.title}</h4>
      {section.items&&section.items.length>0&&<div className="dash-kv">{section.items.map(item=><div key={item.label}><small>{item.label}</small>{item.tone?<Chip tone={item.tone}>{show(item.value)}</Chip>:show(item.value)}{item.note&&<em>{item.note}</em>}</div>)}</div>}
      {section.columns&&<BoardTable section={section} open={open}/>}
      {section.note&&<p className="dash-note">{section.note}</p>}</div>)}
    {(detail.timeline||detail.timelineNote)&&<div className="dash-psec"><h4>Where it stands</h4>
      {detail.timeline&&detail.timeline.length>0&&<ul className="dash-timeline">{detail.timeline.map((step,index)=><li key={index} className={step.state}><b>{step.label}</b><small>{step.note}</small></li>)}</ul>}
      {detail.timelineNote&&<p className="dash-note">{detail.timelineNote}</p>}</div>}
    {(detail.links||[]).map(link=><button type="button" key={link.label} className="dash-linkbtn" onClick={()=>open(link.open)}>{link.label}<ChevronRight aria-hidden="true"/></button>)}
    {detail.hint&&<p className="dash-note">{detail.hint}</p>}
  </>;
}

/* The panel that slides in for whatever was clicked. It is a plain div: the app styles every aside as its side menu.
   Each click inside it goes one level deeper; the trail on top
   steps back. For a site of the Payroll tab the panel offers that site's other lists. */
export function Drill({grant,first,from,month,site,drill,close}:{grant:string;first:ListSpec;from:string;month:string;site:string;drill?:[string,string][];close:()=>void}){
  const [trail,setTrail]=useState<{spec:ListSpec;title:string}[]>([{spec:first,title:''}]),[data,setData]=useState<Listing|null>(null),[error,setError]=useState(''),[find,setFind]=useState('');
  const top=trail[trail.length-1],asked=JSON.stringify(top.spec);
  useEffect(()=>{
    let active=true;setData(null);setError('');setFind('');
    api<Listing>(grant,`dashboard/list?list=${encodeURIComponent(asked)}&month=${encodeURIComponent(month)}&site=${encodeURIComponent(site)}`,'GET',undefined,45000)
      .then(answer=>{if(!active)return;const safe=answer&&Array.isArray(answer.rows)?answer:{title:'List',columns:[],rows:[],total:0};setData(safe);
        setTrail(current=>current.map((step,index)=>index===current.length-1&&!step.title?{...step,title:safe.detail?.name||safe.title}:step));})
      .catch(problem=>{if(active)setError((problem as Error).message);});
    return()=>{active=false;};
  },[grant,asked,month,site]);
  const back=useCallback(()=>setTrail(current=>current.length>1?current.slice(0,-1):current),[]);
  useEffect(()=>{const onKey=(event:KeyboardEvent)=>{if(event.key!=='Escape')return;if(trail.length>1)back();else close();};window.addEventListener('keydown',onKey);return()=>window.removeEventListener('keydown',onKey);},[close,back,trail.length]);
  const push:Open=spec=>setTrail(current=>[...current,{spec,title:''}]);
  const needle=find.trim().toLowerCase();
  const rows=useMemo(()=>(data?.rows||[]).filter(row=>!needle||Object.entries(row).some(([key,value])=>key!=='open'&&String(value??'').toLowerCase().includes(needle))),[data,needle]);
  const columns=data?.columns||[],detail=data?.detail,title=detail?.name||data?.title||'';
  return <><div className="dash-shade" onClick={close}/>
    <div className="dash-panel" role="dialog" aria-modal="true" aria-label={title||'Detail'}>
      <div className="dash-phead">
        <div className="dash-crumbs" role="navigation" aria-label="Where you are"><button type="button" onClick={close}>{from}</button>{trail.map((step,index)=><span key={index}> › {index<trail.length-1?<button type="button" onClick={()=>setTrail(current=>current.slice(0,index+1))}>{step.title||'…'}</button>:<span>{step.title||'…'}</span>}</span>)}</div>
        <div className="dash-ptitle">
          {trail.length>1&&<button type="button" className="sq" aria-label="Back" onClick={back}><ArrowLeft aria-hidden="true"/></button>}
          {detail&&<span className="dash-avatar" aria-hidden="true">{detail.name.split(/\s+/).map(word=>word[0]).slice(0,2).join('').toUpperCase()}</span>}
          <div className="grow"><h3>{title||'Reading…'}</h3>{detail?<><div className="sub">{detail.sub}</div><div className="chips">{(detail.chips||[]).map(chip=><Chip key={chip.text} tone={chip.tone}>{chip.text}</Chip>)}</div></>:data&&<div className="dash-pbig">{show(data.total)}</div>}</div>
          <button type="button" className="sq" aria-label="Close" onClick={close}><X aria-hidden="true"/></button>
        </div>
        {top.spec.k==='pay'&&drill&&<div className="dash-ptabs" role="group" aria-label="Lists of this site">{drill.map(([key,label])=><button key={key} type="button" className={top.spec.list===key?'on':''} aria-pressed={top.spec.list===key} onClick={()=>setTrail(current=>[...current.slice(0,-1),{spec:{...top.spec,list:key},title:''}])}>{label}</button>)}</div>}
      </div>
      <div className="dash-pbody">
        {error?<p role="alert" className="error">{error}</p>:!data?<p role="status">Reading…</p>:detail?<DetailView detail={detail} open={push}/>:<>
          {(data.breakups||[]).map(group=><div className="dash-psec" key={group.title}><h4>{group.title} · click one to narrow down</h4><Bars items={group.items} open={push}/></div>)}
          <div className="dash-psec"><h4>The list{data.rows.some(row=>row.open)?' · click a name to open it':''}</h4>
            {data.total>0?<><div className="dash-ptools"><input type="search" aria-label="Search in this list" placeholder="Search in this list…" value={find} onChange={event=>setFind(event.target.value)}/>
              <span>{needle?`${rows.length} of ${show(data.total)}`:`${show(data.total)} in all`}</span>
              <button type="button" disabled={!rows.length} onClick={()=>void downloadExcel('dashboard-list.xlsx',columns.map(column=>column.label),rows.map(row=>Object.fromEntries(columns.map(column=>[column.label,row[column.key]??'']))))}><Download aria-hidden="true"/>Export to Excel</button></div>
              {rows.length?<BoardTable section={{title:'',columns,rows}} open={push}/>:<p className="dash-empty">Nothing in this list matches.</p>}</>
              :<p className="dash-empty"><Chip tone="good">Nothing here</Chip> There is no record behind this number.</p>}
            {data.note&&<p className="dash-note">{data.note}</p>}</div>
        </>}
      </div>
    </div></>;
}

export default function Dashboard({tab,select,grant,actor,notice,canApprove,payrollView=false,systemView=false}:{
  tab:DashboardView;select:(tab:DashboardView)=>void;grant:string;actor:string;notice:(message:string)=>void;canApprove:boolean;payrollView?:boolean;systemView?:boolean;
}){
  const key=DASHBOARD_TABS.find(([,label])=>label===tab)?.[0]||'overview',payroll=key==='payroll';
  /* The Payroll tab keeps a month of its own: salary is made for the month that ended, the other tabs open on this month. */
  const [month,setMonth]=useState(''),[payMonth,setPayMonth]=useState(''),[site,setSite]=useState(''),[refresh,setRefresh]=useState(0);
  const [board,setBoard]=useState<Board|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false),[open,setOpen]=useState<{spec:ListSpec;drill?:[string,string][]}|null>(null);
  const asked=payroll?payMonth:month;
  useEffect(()=>{
    let active=true;setBusy(true);
    api<Board>(grant,`dashboard?tab=${key}&month=${encodeURIComponent(asked)}&site=${encodeURIComponent(payroll?'':site)}`,'GET',undefined,45000)
      .then(answer=>{if(!active)return;setBoard({...(answer||{}),tab:key,sections:Array.isArray(answer?.sections)?answer.sections:[]});setError('');})
      .catch(problem=>{if(active){setError((problem as Error).message);setBoard(null);}})
      .finally(()=>{if(active)setBusy(false);});
    return()=>{active=false;};
  },[grant,key,asked,site,payroll,refresh]);
  useEffect(()=>{const timer=window.setInterval(()=>{if(document.visibilityState==='visible')setRefresh(value=>value+1);},DASHBOARD_REFRESH_MS);return()=>window.clearInterval(timer);},[]);
  const close=useCallback(()=>setOpen(null),[]);
  const offered=dashboardTabsFor(payrollView,systemView),shown=board?.tab===key?board:null,sections=shown?.sections||[];
  /* The band and the counts on the tabs stay as last read while another tab is being read. */
  const [last,setLast]=useState<{hero:Item[];badges:Record<string,Badge>}>({hero:[],badges:{}});
  useEffect(()=>{if(board?.hero)setLast({hero:board.hero,badges:board.badges||{}});},[board]);
  const kept=shown?.hero?{hero:shown.hero,badges:shown.badges||{}}:last;
  const drill=sections.find(section=>section.drill)?.drill;
  const openList:Open=spec=>setOpen({spec,drill});
  return <div className="dash">
    <div className="dash-hero">
      <div className="dash-herotop">
        <span className="asof" role="status">{busy?'Reading…':shown?.asOf?`As of ${shown.asOf}`:''}</span>
        <label>Month<select value={shown?.month||asked} onChange={event=>(payroll?setPayMonth:setMonth)(event.target.value)}>{(shown?.months||[]).map(one=><option key={one.key} value={one.key}>{one.label}</option>)}</select></label>
        {!payroll&&(shown?.sites?.length||0)>1&&<label>Site<select value={site} onChange={event=>setSite(event.target.value)}><option value="">All my sites</option>{shown!.sites!.map(one=><option key={one.id} value={one.id}>{one.name}</option>)}</select></label>}
        <button type="button" onClick={()=>setRefresh(value=>value+1)} disabled={busy}><RefreshCw aria-hidden="true"/>Refresh</button>
      </div>
      {kept.hero.length>0&&<div className="dash-hstats">{kept.hero.map(item=><Tap key={item.label} list={item.value==='—'?undefined:item.list} open={openList} className="dash-hstat">
        <span className="l"><span>{item.label}</span>{item.list&&<ChevronRight aria-hidden="true"/>}</span><strong>{show(item.value)}</strong><span className="s"><span className="pill">{item.note}</span>{item.spark&&<Spark values={item.spark}/>}</span></Tap>)}</div>}
    </div>
    <div className="dash-tabs" role="group" aria-label="Dashboard views">
      {offered.map(label=>{const badge=kept.badges[DASHBOARD_TABS.find(([,name])=>name===label)![0]];
        return <button key={label} type="button" className={tab===label?'selected':''} aria-pressed={tab===label} title={badge?.n?`${label}: ${badge.n}`:undefined} onClick={()=>select(label)}>{label}{badge&&badge.n>0&&<b className={badge.tone||''} aria-hidden="true">{show(badge.n)}</b>}</button>;})}
    </div>
    <WorkingNow grant={grant}/>
    {error&&<p role="alert" className="error">{error}</p>}
    <div className={'dash-grid'+(busy?' busy':'')}>{sections.map((section,index)=><Part key={key+index} section={section} open={openList}/>)}</div>
    {key==='approvals'&&(canApprove?<Approvals grant={grant} actor={actor} notice={notice}/>:<p className="dash-note">Approval Management access is required to decide approvals from here.</p>)}
    {open&&<Drill key={JSON.stringify(open.spec)} grant={grant} first={open.spec} from={tab} month={shown?.month||asked} site={payroll?'':site} drill={open.drill} close={close}/>}
  </div>;
}

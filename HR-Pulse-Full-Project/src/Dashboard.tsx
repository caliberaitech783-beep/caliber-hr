import {Fragment,useCallback,useEffect,useMemo,useRef,useState,type ReactNode} from 'react';
import {matchesSmartSearch} from '../server/smart-search.mjs';
import {AlertTriangle,ArrowLeft,CalendarDays,ChevronRight,Clock,Download,FileText,Fingerprint,IdCard,IndianRupee,Package,RefreshCw,ShieldCheck,TrendingUp,Users,X} from 'lucide-react';
import {api} from './api';
import {Approvals} from './Modules';
import WorkingNow from './WorkingNow';
import DriverMaster from './DriverMaster';
import PersonFormWaiting from './PersonFormWaiting';
import {BankWaitingBox} from './BankUpdates';
import ExcelMoved from './ExcelMoved';
import BiometricLive from './BiometricLive';
import LicenceCompliance from './LicenceCompliance';
import PersonForm from './PersonForm';
import PersonFormPage,{listedFrom,personList,type DraftInfo,type Listed,type Mark} from './PersonFormPage';
import LicenceUpdate,{checkedAt,licenceWords,type LicenceCheck,type LicenceDone,type LicenceState} from './LicenceUpdate';
import {downloadExcel} from './excelFiles';
import {SortableHeader,useTableSort} from './sorting/SortableHeader';
import './dashboard.css';
import './hr-analytics.css';
import {siteIdChoices} from './offeredSites';
import BiometricStatus from './BiometricStatus';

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
   the server as the person working; nothing of Pulse-II is shown in a frame here.
   HR Analytics (owner, 15 Dec 2026): "P1. IS THE DASHBOARD AND P2. IS THE HR ANALYTICS MOST OF THE THINGS ARE SAME ...
   MAKE THIS BOTH IN ONE SINGLE DASHBOARD AND NAME IT HR ANALYTICS"; shown docs/HR-Analytics-Merged-Preview.html, "Yes,
   build it". So this page is HR Analytics: eleven tabs, each figure once, the server putting the Dashboard's parts and
   HR Analytics' parts together (merged() in server/dashboard.mjs). A band of five figures, filters for the site, the
   kind of work, the month and the months of the trends, and Working now on the Overview only. */
export const DASHBOARD_TABS=[['overview','Overview'],['people','People & workforce'],['attrition','Attrition & retention'],['attendance','Attendance'],['leave','Leave & OD'],
  ['payroll','Payroll & cost'],['approvals','Approvals'],['documents','Documents & data health'],['hiring','Hiring & training'],['mess-assets','Mess & assets'],['system','System']] as const;
export type DashboardView=typeof DASHBOARD_TABS[number][1];
export const dashboardTabs:readonly DashboardView[]=DASHBOARD_TABS.map(([,label])=>label);
/** The tabs a login is offered: Payroll & cost with Payroll Management, System for a login at Admin level (the server decides again). */
export const dashboardTabsFor=(payroll:boolean,system:boolean):DashboardView[]=>dashboardTabs.filter(label=>(label!=='Payroll & cost'||payroll)&&(label!=='System'||system));
export const KINDS=[['all','Everyone'],['driving','Drivers & operators'],['others','Other staff']] as const;
export const PERIODS=['12','6','3'] as const;
export const DASHBOARD_REFRESH_MS=5*60_000;

type Cell=string|number|null|undefined;
export type ListSpec=Record<string,string>;
export type Item={label:string;value?:Cell;note?:string;tone?:string;list?:ListSpec;text?:string;sub?:string;n?:number;unit?:string;ring?:number;spark?:number[];group?:string};
type Column={key:string;label:string;num?:boolean};
type Row={[key:string]:unknown;list?:ListSpec;lists?:Record<string,ListSpec>;open?:ListSpec;tone?:string;label?:string;site?:string;cells?:(number|null)[];values?:number[]};
export type Section={type:string;title?:string;note?:string;width?:string;empty?:string;items?:Item[];columns?:(Column|string)[];rows?:Row[];series?:string[];center?:string;bar?:string;
  total?:Record<string,Cell>|null;totalLists?:Record<string,ListSpec>;days?:string[];cell?:ListSpec;toneKey?:string;text?:string;kept?:boolean;drill?:[string,string][];
  labels?:string[];unit?:string;low?:string;high?:string;tall?:boolean;period?:string};
type Series={name:string;values:number[];lists?:ListSpec[]};
type GridRow={label:string;cells:(number|null)[];lists?:(ListSpec|null)[]};
type Badge={n:number;tone?:string};
type Board={tab?:string;asOf?:string;month?:string;months?:{key:string;label:string}[];sites?:{id:string;name:string}[];site?:string;hero?:Item[];badges?:Record<string,Badge>;sections?:Section[];
  period?:{months:number;label:string}};
export type DetailSection={title:string;note?:string;empty?:string;toneKey?:string;items?:Item[];columns?:Column[];rows?:Row[]};
export type Detail={name:string;sub?:string;hint?:string;chips?:{text:string;tone?:string}[];sections?:DetailSection[];timeline?:{label:string;note?:string;state:string}[];timelineNote?:string;links?:{label:string;open:ListSpec}[];form?:string};
export type Listing={title:string;columns:Column[];rows:Row[];total:number;note?:string;breakups?:{title:string;items:Item[]}[];detail?:Detail};
export type Open=(spec:ListSpec)=>void;

export const show=(value:unknown):string=>value===null||value===undefined?'':typeof value==='number'?value.toLocaleString('en-IN'):String(value);
/* What a heading sorts by: a rupee figure and a percentage as numbers, a date written 14-12-2026 as its day. */
function sortValue(value:unknown){
  if(typeof value!=='string')return value??'';
  if(/^₹/.test(value))return Number(value.replace(/[^0-9.-]/g,''))||0;
  if(/^\d+(\.\d+)?%$/.test(value))return Number(value.slice(0,-1));
  if(/^\d+ \/ \d+$/.test(value))return Number(value.split(' ')[0]);
  const day=value.match(/^(\d{2})-(\d{2})-(\d{4})(.*)$/);
  return day?`${day[3]}-${day[2]}-${day[1]}${day[4]}`:value;
}
const SERIES=['var(--dash-s1)','var(--dash-s2)','var(--dash-s3)','var(--dash-s4)'];
const widthOf=(section:Section)=>'dash-'+(section.width||(['list','meter','steps','alerts','bars','columns','donut'].includes(section.type)?'half':'full'))+(section.tall?' dash-tall':'');
function iconFor(label:string){
  const text=label.toLowerCase();
  const Icon=/₹|pay|salary|gross|loan|sheet|roster locked/.test(text)?IndianRupee:/biometric|machine|punch|\.dat|site-days|rectified|manual attendance/.test(text)?Fingerprint:/document|licen|vt cert|medical|uan|bank|detail|missing/.test(text)?FileText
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

/* lead: a first column of the page's own (tick boxes); extra: a column before act. Neither is sorted. */
export function BoardTable({section,open,act,extra,lead}:{section:Section|DetailSection;open:Open;act?:{label:string;cell:(row:Row)=>ReactNode};extra?:{label:string;cell:(row:Row)=>ReactNode};lead?:{head:ReactNode;cell:(row:Row)=>ReactNode}}){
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
  return <div className="dash-scroll"><table className="dash-table"><thead><tr>{lead&&<th className="dash-tick" data-smart-print-skip>{lead.head}</th>}{columns.map(column=><SortableHeader key={column.key} className={column.num&&column.key!==bar?'num':''} label={column.label} sortKey={column.key} sort={sort} onSort={onSort}/>)}{extra&&<th>{extra.label}</th>}{act&&<th className="dash-act">{act.label}</th>}</tr></thead>
    <tbody>{sorted.map((row,index)=><tr key={index}>{lead&&<td className="dash-tick">{lead.cell(row)}</td>}{columns.map((column,place)=><td key={column.key} className={column.num&&column.key!==bar?'num':''}>{cell(row,column,place)}</td>)}{extra&&<td>{extra.cell(row)}</td>}{act&&<td className="dash-act">{act.cell(row)}</td>}</tr>)}</tbody>
    {total&&<tfoot><tr>{lead&&<td/>}{columns.map(column=>{const value=show(total[column.key]),spec=totalLists?.[column.key];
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

/* The two charts of HR Analytics, month by month (they came with its first page, HrAnalytics.tsx, 15 Dec 2026). */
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
function Trend({section,open}:{section:Section;open:Open}){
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
function Grid({section,open}:{section:Section;open:Open}){
  const rows=(section.rows||[]) as unknown as GridRow[],columns=(section.columns||[]) as string[],unit=section.unit||'';
  if(!rows.length)return <p className="dash-empty">{section.empty||'Nothing to show.'}</p>;
  const figures=rows.flatMap(row=>row.cells.filter((cell):cell is number=>cell!==null)),least=figures.length?Math.min(...figures):0,largest=figures.length?Math.max(...figures):1;
  const shade=(value:number)=>{const strength=0.08+(value-least)/((largest-least)||1)*0.82;return {background:`rgba(106,76,226,${strength.toFixed(2)})`,color:strength>0.5?'#fff':'#1f1830'};};
  return <><div className="dash-key ha-ramp"><span>{section.low||'less'} · {show(least)}{unit}</span><i/><span>{show(largest)}{unit} · {section.high||'more'}</span></div>
    <div className="dash-scroll"><table className="ha-grid"><thead><tr><th><span className="sr-only">Group</span></th>{columns.map(column=><th key={column} scope="col">{column}</th>)}</tr></thead>
      <tbody>{rows.map(row=><tr key={row.label}><th scope="row">{row.label}</th>{row.cells.map((cell,index)=>{const tip=`${row.label} · ${columns[index]}: ${cell===null?'nothing yet':show(cell)+unit}`,spec=row.lists?.[index];
        return <td key={index}>{cell===null?<span className="none" title={tip}>—</span>:spec&&cell?<button type="button" style={shade(cell)} title={tip} aria-label={tip} onClick={()=>open(spec)}>{show(cell)}{unit}</button>
          :<span style={shade(cell)} title={tip}>{show(cell)}{unit}</span>}</td>;})}</tr>)}</tbody></table></div></>;
}

export function Part({section,open}:{section:Section;open:Open}){
  const items=section.items||[];
  if(section.type==='heading')return <h3 className="dash-sect">{section.title}</h3>;
  if(section.type==='trend'||section.type==='grid')return <section className={'dash-card ha-chart dash-'+(section.width||'full')}>{section.title&&<h2>{section.title}</h2>}
    {section.type==='trend'?<Trend section={section} open={open}/>:<Grid section={section} open={open}/>}{section.note&&<p className="dash-note">{section.note}</p>}</section>;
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
        <div className="dash-scroll"><table className="dash-heat"><thead><tr><th>Site</th>{((section.columns||[]) as string[]).map(day=><th key={day}>{day}</th>)}</tr></thead>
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
    /* One card may hold two kinds of line (Needs your attention: To act on, What stands out); each kind gets a heading. */
    if(section.type==='alerts')return <div className="dash-alerts">{items.map((item,index)=><Fragment key={index}>{item.group&&item.group!==items[index-1]?.group&&<h4 className="dash-agroup">{item.group}</h4>}
      <Tap list={item.list} open={open} className={'dash-alert '+(item.tone||'')}>
      <span className="n">{typeof item.n==='number'?show(item.n):<AlertTriangle aria-hidden="true"/>}{item.unit&&<small>{item.unit}</small>}</span><span><b>{item.text}</b>{item.sub&&<small>{item.sub}</small>}</span>{item.list&&<ChevronRight className="go" aria-hidden="true"/>}</Tap></Fragment>)}</div>;
    return null;
  };
  return <section className={'dash-card '+widthOf(section)+(section.type==='donut'?' dash-donut-card':'')}>{section.title&&<h2>{section.title}</h2>}{inside()}{section.note&&<p className="dash-note">{section.note}</p>}{section.type==='donut'&&<DonutInsight items={items}/>}</section>;
}

/* One employee or one request, as the server describes it. */
export function DetailView({detail,open}:{detail:Detail;open:Open}){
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
/* Has a card come with the employee form in this visit? Then a person pressed in a list opens as the full page at once. */
const formSeen={yes:false};
export function Drill({grant,first,from,month,site,kind='all',drill,close}:{grant:string;first:ListSpec;from:string;month:string;site:string;kind?:string;drill?:[string,string][];close:()=>void}){
  const [trail,setTrail]=useState<{spec:ListSpec;title:string}[]>([{spec:first,title:''}]),[data,setData]=useState<Listing|null>(null),[error,setError]=useState(''),[find,setFind]=useState('');
  /* Update licence (LicenceUpdate.tsx): the line being updated, the lines whose OTP is waiting, what was saved, and a count that reads the list again. */
  const [licence,setLicence]=useState(''),[waiting,setWaiting]=useState<Map<string,LicenceState>>(new Map()),[saved,setSaved]=useState(''),[again,setAgain]=useState(0);
  /* Checked with transport dept. (licence-verify.mjs), only when the server has a verification service: the last check of each line, the lines ticked, and the run of Verify ticked. */
  const [byHand,setByHand]=useState(false),[verify,setVerify]=useState<{enabled:boolean;rate:number;max:number}|null>(null),[checks,setChecks]=useState<Record<string,LicenceCheck>>({}),[ticked,setTicked]=useState<Set<string>>(new Set()),[run,setRun]=useState('');
  const top=trail[trail.length-1],asked=JSON.stringify(top.spec);
  /* The employee form as a full page, employee wise (29 Dec 2026, PersonFormPage.tsx): a card that comes with the form (a
     login that may edit) is drawn as the page, with the employees of the list it was opened from on the left. A login
     that may only read keeps this side panel. wide stays as it is while the next person is read, so the page does not
     jump to the panel and back. */
  const [wide,setWide]=useState(()=>first.k==='person'&&formSeen.yes),[formHere,setFormHere]=useState(false),[listed,setListed]=useState(()=>first.k==='person'?{...personList}:{people:[] as Listed[],title:'',back:''});
  useEffect(()=>{personList.people=[];personList.title='';personList.back='';},[]);
  const [marks,setMarks]=useState<Map<string,Mark>>(new Map()),[counts,setCounts]=useState<Map<string,[number,number,boolean]>>(new Map()),[keptAt,setKeptAt]=useState(0),[drafts,setDrafts]=useState<Map<string,DraftInfo>>(new Map());
  const [ask,setAsk]=useState<{then:()=>void;boxes:number}|null>(null),keeper=useRef<null|(()=>Promise<string>)>(null),drafter=useRef<null|(()=>Promise<string>)>(null),nextRef=useRef<Listed|null>(null),carry=useRef(''),onEscape=useRef(()=>{});
  useEffect(()=>{
    let active=true;setData(null);setError('');setFind('');setLicence('');setTicked(new Set());setRun('');
    api<Listing>(grant,`dashboard/list?list=${encodeURIComponent(asked)}&month=${encodeURIComponent(month)}&site=${encodeURIComponent(site)}&kind=${encodeURIComponent(kind)}`,'GET',undefined,45000)
      .then(answer=>{if(!active)return;const safe=answer&&Array.isArray(answer.rows)?answer:{title:'List',columns:[],rows:[],total:0};setData(safe);setWide(Boolean(safe.detail?.form));setFormHere(Boolean(safe.detail?.form));if(safe.detail?.form)formSeen.yes=true;
        setTrail(current=>current.map((step,index)=>index===current.length-1&&!step.title?{...step,title:safe.detail?.name||safe.title}:step));})
      .catch(problem=>{if(active)setError((problem as Error).message);});
    return()=>{active=false;};
  },[grant,asked,month,site,kind,again]);
  /* What was saved is said on the card or list it was saved from, not on the next one opened. */
  useEffect(()=>{setSaved(carry.current);carry.current='';},[asked]);
  const hasLicence=Boolean(data?.rows.some(row=>row.licence));
  useEffect(()=>{
    if(!hasLicence)return;
    let active=true;
    api<{waiting:string[];kept?:string[];checks?:Record<string,LicenceCheck>;parivahan?:boolean;verify?:{enabled:boolean;rate:number;max:number}}>(grant,'licence-updates').then(out=>{if(!active)return;setWaiting(new Map([...(out.kept||[]).map(id=>[id,'kept'] as const),...(out.waiting||[]).map(id=>[id,'otp'] as const)]));setVerify(out.verify?.enabled?out.verify:null);setByHand(Boolean(out.parivahan));setChecks(out.checks||{});}).catch(()=>{});
    return()=>{active=false;};
  },[grant,hasLicence,again]);
  const personOf=(row:Row)=>String(row.open?.id||'');
  const licenceAct=hasLicence?{label:'Licence',cell:(row:Row)=>row.licence&&personOf(row)?<button type="button" className="dash-licbtn" aria-label={`Update licence of ${String(row.code||'')} ${String(row.name||'')}`.trim()} onClick={()=>{setSaved('');setLicence(personOf(row));}}><IdCard aria-hidden="true"/>{waiting.get(personOf(row))==='otp'?'Enter RHR OTP':waiting.get(personOf(row))==='kept'?'Kept, OTP not sent':'Update licence'}</button>:null}:undefined;
  /* The boxes typed in the employee form and not sent yet: kept while the card is read again after a licence save. */
  const draft=useRef<{person:string;values:Record<string,string>}>({person:'',values:{}});
  useEffect(()=>{draft.current={person:'',values:{}};},[asked]);
  const licenceSaved=(done:LicenceDone)=>{setLicence('');const boxes=draft.current.person===licence?Object.keys(draft.current.values).length:0;
    setSaved(`${licenceWords(done)} The ${data?.detail?'card':'list below'} is read again.${boxes?` Only the licence was saved: the ${boxes} box${boxes===1?'':'es'} changed in the employee form ${boxes===1?'is':'are'} still there and not saved yet. Press Send OTP to RHR or Keep in waiting list for ${boxes===1?'it':'them'}.`:''}`);setAgain(count=>count+1);};
  const licenceBox=licence&&<LicenceUpdate key={licence} grant={grant} person={licence} onClose={()=>setLicence('')} onWaiting={(person,state)=>setWaiting(current=>new Map(current).set(person,state))} onChecked={(person,check)=>{if(!check.noDob)setChecks(current=>({...current,[person]:check}));}} onSaved={licenceSaved}/>;
  const back=useCallback(()=>setTrail(current=>current.length>1?current.slice(0,-1):current),[]);
  useEffect(()=>{const onKey=(event:KeyboardEvent)=>{if(event.key==='Escape')onEscape.current();};window.addEventListener('keydown',onKey);return()=>window.removeEventListener('keydown',onKey);},[]);
  /* Who of the list has a change kept or waiting for its OTP: read when the page opens and after each keep or save. */
  useEffect(()=>{
    if(!formHere)return;
    let active=true;
    Promise.resolve().then(()=>api<{drafts?:string[];shared?:DraftInfo[];rows?:{person:string;batch:string|null;stage?:string;correction?:string}[]}>(grant,'person-form?waiting=1'))
      .then(out=>{if(active)setDrafts(new Map((out.shared||[]).map(one=>[one.person,one] as const)));if(active)setMarks(new Map<string,Mark>([...(out.drafts||[]).map(id=>[id,'draft'] as const),...(out?.rows||[]).map(row=>[String(row.person),row.stage==='BACK'?'back':row.correction?'correction':row.batch?(row.stage==='SITE'?'site':'otp'):'kept'] as const)]));}).catch(()=>{});
    return()=>{active=false;};
  },[grant,formHere,again,keptAt]);
  const push:Open=spec=>setTrail(current=>[...current,{spec,title:''}]);
  const needle=find.trim().toLowerCase();
  const rows=useMemo(()=>(data?.rows||[]).filter(row=>matchesSmartSearch(needle,Object.entries(row).filter(([key])=>key!=='open'&&key!=='licence').map(([,value])=>value))),[data,needle]);
  /* A search clears the ticks, so nobody hidden is checked. */
  useEffect(()=>{setTicked(new Set());},[needle]);
  const canVerify=Boolean(verify&&hasLicence&&!data?.detail),tickable=canVerify?rows.filter(row=>row.licence&&personOf(row)).map(personOf):[],most=verify?.max||60;
  /* The column shows a check on Parivahan (made by hand, free) or with the paid service, whichever is the last. */
  const showMarks=Boolean((verify||byHand)&&hasLicence&&!data?.detail);
  const checkMark=showMarks?{label:verify?'Checked with transport dept.':'Checked on Parivahan',cell:(row:Row)=>{const mark=checks[personOf(row)];
    return !row.licence?null:mark?<span className="dash-licmark"><Chip tone={mark.tone==='plain'?undefined:mark.tone}>{mark.word}</Chip>{(mark.notes||[]).map(note=><small key={note}>{note}</small>)}{mark.at&&<small>{mark.source==='PARIVAHAN'?'Parivahan · ':''}{checkedAt(mark.at)}{mark.by?` · ${mark.by}`:''}</small>}</span>:<span className="dash-zero">Not checked</span>;}}:undefined;
  const tickLead=canVerify?{head:<input type="checkbox" aria-label={`Tick every line shown (${most} at most)`} checked={tickable.length>0&&ticked.size>=Math.min(tickable.length,most)} disabled={Boolean(run)||!tickable.length} onChange={event=>setTicked(new Set(event.target.checked?tickable.slice(0,most):[]))}/>,
    cell:(row:Row)=>row.licence&&personOf(row)?<input type="checkbox" aria-label={`Tick ${String(row.code||'')} ${String(row.name||'')}`.trim()} checked={ticked.has(personOf(row))} disabled={Boolean(run)||(!ticked.has(personOf(row))&&ticked.size>=most)} onChange={event=>setTicked(current=>{const next=new Set(current);if(event.target.checked)next.add(personOf(row));else next.delete(personOf(row));return next;})}/>:null}:undefined;
  /* Ten at a time, so one slow answer of the service does not lose the whole run; what was checked shows as it comes. */
  async function verifyTicked(){
    const ids=[...ticked];let done=0,charged=0;const failed:string[]=[];
    for(let at=0;at<ids.length;at+=10){
      setRun(`Checking… ${done} of ${ids.length} done`);
      try{const out=await api<{results:(LicenceCheck&{person:string;error?:string})[]}>(grant,'licence-updates','POST',{action:'checkMany',people:ids.slice(at,at+10)},180_000);
        const fresh:Record<string,LicenceCheck>={};
        for(const one of out.results){if(one.error)failed.push(one.error);else{if(!one.noDob)fresh[one.person]=one;else failed.push('No date of birth on record');if(one.charged)charged++;}}
        setChecks(current=>({...current,...fresh}));}
      catch(problem){failed.push((problem as Error).message);}
      done=Math.min(ids.length,at+10);
    }
    const why=[...new Set(failed)];
    setTicked(new Set());setRun('');
    setSaved(`${ids.length-failed.length} of ${ids.length} checked with the transport department${verify?.rate?`, ${charged} charged (about ₹${charged*verify.rate})`:`, ${charged} charged`}.${failed.length?` ${failed.length} not checked: ${why.join('; ')}`:''} Nothing on record was changed.`);
  }
  const columns=data?.columns||[],detail=data?.detail,title=detail?.name||data?.title||'';
  /* Leaving an employee with boxes typed and not kept asks once (point 7): save them as the draft of the site (complete or not), keep, leave without keeping, or stay. */
  const nobody={person:'',values:{}};
  const leave=(then:()=>void)=>{const boxes=wide&&detail?.form&&draft.current.person===detail.form?Object.keys(draft.current.values).length:0;if(boxes)setAsk({then,boxes});else then();};
  onEscape.current=()=>{if(ask)setAsk(null);else leave(trail.length>1?back:close);};
  const move=(one:Listed)=>setTrail(current=>[...current.slice(0,-1),{spec:one.open,title:''}]);
  async function keepAndLeave(way=keeper){
    const run=way.current,then=ask?.then;setAsk(null);
    if(!run||!then){setSaved('Not kept: complete all required details and scans first, then press Keep in waiting list.');return;}
    const message=await run();if(!message)return;
    draft.current=nobody;carry.current=message;setKeptAt(count=>count+1);then();
  }
  if(wide){
    const here=listed.people.find(one=>one.id===top.spec.id),inList=Boolean(here);
    const formSaved=(message:string)=>{draft.current=nobody;setSaved(message);setAgain(count=>count+1);setKeptAt(count=>count+1);};
    return <><PersonFormPage back={trail.length>1?'the list':listed.back||from} where={[from,...trail.slice(0,-1).map(step=>step.title),inList&&trail.length===1?listed.title:''].filter(Boolean).join(' › ')}
      people={inList?listed.people:[]} at={String(top.spec.id||'')} marks={marks} counts={counts} drafts={drafts} go={one=>leave(()=>move(one))} close={()=>leave(trail.length>1?back:close)} nextRef={nextRef}
      name={detail?.name||here?.name||''} sub={detail?.sub||[here?.code,here?.sub].filter(Boolean).join(' · ')} chips={detail?(detail.chips||[]).map(chip=><Chip key={chip.text} tone={chip.tone}>{chip.text}</Chip>):undefined}>
      {error?<p role="alert" className="error">{error}</p>:!data||!detail?<p role="status">Reading…</p>:<>
        {saved&&<p className="dash-lic-done" role="status">{saved}</p>}
        {licenceBox}
        {detail.form&&<PersonForm page key={detail.form+':'+again} grant={grant} person={detail.form} draft={draft.current.person===detail.form?draft.current.values:undefined} onDraft={values=>{draft.current={person:detail.form||'',values};}}
          onSaved={formSaved} onLicence={()=>{setSaved('');setLicence(detail.form||'');}} keeper={keeper} drafter={drafter}
          onCount={(filled,total,approved)=>setCounts(current=>{const had=current.get(detail.form||'');return had&&had[0]===filled&&had[1]===total&&had[2]===approved?current:new Map(current).set(detail.form||'',[filled,total,approved]);})}
          onKeptNext={message=>{const next=nextRef.current;if(!next)return formSaved(message);draft.current=nobody;carry.current=message+' The next employee is open.';setKeptAt(count=>count+1);move(next);}}/>}
        <details className="pf-more"><summary>More on record: the employee's card</summary><DetailView detail={detail} open={spec=>leave(()=>push(spec))}/></details></>}
    </PersonFormPage>
    {ask&&<div className="pf-ask-shade"><div className="pf-ask" role="alertdialog" aria-modal="true" aria-label="Boxes typed and not kept">
      <p><b>{ask.boxes} box{ask.boxes===1?'':'es'} typed for {detail?.name||'this employee'} {ask.boxes===1?'is':'are'} not kept.</b> Save as draft keeps them, complete or not, for everyone at the site who can edit this employee. Keep in waiting list holds a complete change for the OTP. Nothing goes into the Employee Master before the OTP.</p>
      <div><button type="button" className="go" disabled={!keeper.current} onClick={()=>void keepAndLeave()}>Keep in waiting list</button>
        <button type="button" className="go" disabled={!drafter.current} onClick={()=>void keepAndLeave(drafter)}>Save as draft</button>
        <button type="button" onClick={()=>{const then=ask.then;setAsk(null);draft.current=nobody;then();}}>Leave without keeping</button>
        <button type="button" onClick={()=>setAsk(null)}>Stay here</button></div></div></div>}</>;
  }
  return <><div className="dash-shade" onClick={close}/>
    <div className="dash-panel" data-smart-print="on" role="dialog" aria-modal="true" aria-label={title||'Detail'}>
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
        {error?<p role="alert" className="error">{error}</p>:!data?<p role="status">Reading…</p>:detail?<>
          {saved&&<p className="dash-lic-done" role="status">{saved}</p>}
          {detail.form&&<PersonForm key={detail.form+':'+again} grant={grant} person={detail.form} draft={draft.current.person===detail.form?draft.current.values:undefined} onDraft={values=>{draft.current={person:detail.form||'',values};}} onSaved={message=>{draft.current={person:'',values:{}};setSaved(message);setAgain(count=>count+1);}} onLicence={()=>{setSaved('');setLicence(detail.form||'');}}/>}
          {licenceBox}
          <DetailView detail={detail} open={push}/></>:<>
          {(data.breakups||[]).map(group=><div className="dash-psec" key={group.title}><h4>{group.title} · click one to narrow down</h4><Bars items={group.items} open={push}/></div>)}
          {saved&&<p className="dash-lic-done" role="status">{saved}</p>}
          {licenceBox}
          <div className="dash-psec"><h4>The list{data.rows.some(row=>row.open)?' · click a name to open it':''}{hasLicence?' · Update licence takes the new DL number, saved after the RHR\'s OTP, single or many together (a first entry at once)':''}</h4>
            {data.total>0?<><div className="dash-ptools"><input type="search" aria-label="Search in this list" data-smart-search placeholder="Search in this list…" value={find} onChange={event=>setFind(event.target.value)}/>
              <span>{needle?`${rows.length} of ${show(data.total)}`:`${show(data.total)} in all`}</span>
              <button type="button" disabled={!rows.length} onClick={()=>void downloadExcel(`${title||'dashboard-list'}.xlsx`.replace(/[\\/:*?"<>|·,]+/g,' ').replace(/\s+/g,' '),columns.map(column=>column.label),rows.map(row=>Object.fromEntries(columns.map(column=>[column.label,row[column.key]??'']))),{title:title||'Dashboard list',lines:needle?[`Search “${find}”`]:[]})}><Download aria-hidden="true"/>Export to Excel</button></div>
              {canVerify&&<div className="dash-licbulk" data-smart-print-skip><button type="button" disabled={!ticked.size||Boolean(run)} onClick={()=>void verifyTicked()}><ShieldCheck aria-hidden="true"/>{run||(ticked.size?`Verify ${ticked.size} ticked`:'Verify ticked')}</button>
                <span>{ticked.size?`${ticked.size} check${ticked.size===1?'':'s'}${verify?.rate?`, about ₹${ticked.size*verify.rate}`:''}. A licence checked in the last 30 days, or a person with no date of birth, is not charged.`:`Tick the employees to check with the transport department (${most} at most at a time). A check only reads; it changes nothing on record.`}</span></div>}
              {rows.length?<BoardTable section={{title:'',columns,rows}} open={spec=>{if(spec.k==='person')setListed({people:listedFrom(rows),title,back:'the list'});push(spec);}} act={licenceAct} extra={checkMark} lead={tickLead}/>:<p className="dash-empty">Nothing in this list matches.</p>}</>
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
  /* Kind of work and Trend over (from HR Analytics): every tab follows them; Trend over sets the whole months of the charts. */
  const [kind,setKind]=useState<string>('all'),[months,setMonths]=useState<string>('12');
  const [board,setBoard]=useState<Board|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false),[open,setOpen]=useState<{spec:ListSpec;drill?:[string,string][]}|null>(null);
  const asked=payroll?payMonth:month;
  useEffect(()=>{
    let active=true;setBusy(true);
    api<Board>(grant,`dashboard?tab=${key}&month=${encodeURIComponent(asked)}&site=${encodeURIComponent(payroll?'':site)}&kind=${kind}&months=${months}`,'GET',undefined,45000)
      .then(answer=>{if(!active)return;setBoard({...(answer||{}),tab:key,sections:Array.isArray(answer?.sections)?answer.sections:[]});setError('');})
      .catch(problem=>{if(active){setError((problem as Error).message);setBoard(null);}})
      .finally(()=>{if(active)setBusy(false);});
    return()=>{active=false;};
  },[grant,key,asked,site,payroll,kind,months,refresh]);
  useEffect(()=>{const timer=window.setInterval(()=>{if(document.visibilityState==='visible')setRefresh(value=>value+1);},DASHBOARD_REFRESH_MS);return()=>window.clearInterval(timer);},[]);
  /* The two waiting lists frozen at the top: read again with the page, after a form was open (a change may be kept), and after an OTP saved. */
  const [formsClosed,setFormsClosed]=useState(0),[savedBoxes,setSavedBoxes]=useState(0),boxesSaved=()=>setSavedBoxes(value=>value+1),boxesAgain=refresh+formsClosed+savedBoxes;
  const close=useCallback(()=>{setOpen(null);setFormsClosed(value=>value+1);},[]);
  const offered=dashboardTabsFor(payrollView,systemView),shown=board?.tab===key?board:null,sections=shown?.sections||[];
  /* The band and the counts on the tabs stay as last read while another tab is being read. */
  const [last,setLast]=useState<{hero:Item[];badges:Record<string,Badge>}>({hero:[],badges:{}});
  useEffect(()=>{if(board?.hero)setLast({hero:board.hero,badges:board.badges||{}});},[board]);
  const kept=shown?.hero?{hero:shown.hero,badges:shown.badges||{}}:last;
  const drill=sections.find(section=>section.drill)?.drill;
  const openList:Open=spec=>setOpen({spec,drill});
  /* The site list stays as last read too, so the filters do not jump while a tab is read. */
  const [lastSites,setSites]=useState<{id:string;name:string}[]>([]);
  useEffect(()=>{if(board?.sites)setSites(board.sites);},[board]);
  const sites=shown?.sites||lastSites;
  const monthLabel=shown?.months?.find(one=>one.key===shown.month)?.label||'';
  /* The lists of Serial No. 1 and 4 are always of every site and kind of work, whatever the filters of the page say. */
  const serial=['driverMaster','leftAdded','licenceCompliance','excelMoved','formChanges'].includes(String(open?.spec.k||''));
  return <div className="dash ha">
    <PersonFormWaiting grant={grant} refresh={boxesAgain} open={openList} onSaved={boxesSaved} bank={<BankWaitingBox grant={grant} refresh={boxesAgain} onSaved={boxesSaved}/>}/>
    <DriverMaster grant={grant} open={openList} saved={savedBoxes} kept={formsClosed} onRefresh={()=>setFormsClosed(value=>value+1)}/>
    <ExcelMoved grant={grant} open={openList}/>
    <BiometricLive grant={grant}/>
    <LicenceCompliance grant={grant} open={openList}/>
    <div className="dash-hero">
      <div className="dash-herotop">
        <span className="asof" role="status">{busy?'Reading…':shown?.asOf?[monthLabel,shown.period?`trends over ${shown.period.label} (whole months)`:'',`as of ${shown.asOf}`].filter(Boolean).join(' · '):''}</span>
        {!payroll&&sites.length>1&&<label>Site<select value={site} onChange={event=>setSite(event.target.value)}><option value="">All my sites</option>{siteIdChoices(sites,site).map(one=><option key={one.value} value={one.value}>{one.label}</option>)}</select></label>}
        <label>Kind of work<select value={kind} onChange={event=>setKind(event.target.value)}>{KINDS.map(([value,name])=><option key={value} value={value}>{name}</option>)}</select></label>
        <label>Month<select value={shown?.month||asked} onChange={event=>(payroll?setPayMonth:setMonth)(event.target.value)}>{(shown?.months||[]).map(one=><option key={one.key} value={one.key}>{one.label}</option>)}</select></label>
        <label>Trend over<select value={months} onChange={event=>setMonths(event.target.value)}>{PERIODS.map(value=><option key={value} value={value}>Last {value} months</option>)}</select></label>
        <button type="button" onClick={()=>setRefresh(value=>value+1)} disabled={busy}><RefreshCw aria-hidden="true"/>Refresh</button>
      </div>
      {kept.hero.length>0&&<div className="dash-hstats">{kept.hero.map(item=><Tap key={item.label} list={item.value==='—'?undefined:item.list} open={openList} className="dash-hstat">
        <span className="l"><span>{item.label}</span>{item.list&&<ChevronRight aria-hidden="true"/>}</span><strong>{show(item.value)}</strong><span className="s"><span className="pill">{item.note}</span>{item.spark&&<Spark values={item.spark}/>}</span></Tap>)}</div>}
    </div>
    <div className="dash-tabs" role="group" aria-label="HR Analytics views">
      {offered.map(label=>{const badge=kept.badges[DASHBOARD_TABS.find(([,name])=>name===label)![0]];
        return <button key={label} type="button" className={tab===label?'selected':''} aria-pressed={tab===label} title={badge?.n?`${label}: ${badge.n}`:undefined} onClick={()=>select(label)}>{label}{badge&&badge.n>0&&<b className={badge.tone||''} aria-hidden="true">{show(badge.n)}</b>}</button>;})}
    </div>
    {/* Working now: on the Overview only (it was under every tab of the Dashboard); its figure is also on System. */}
    {key==='overview'&&<WorkingNow grant={grant}/>}
    {error&&<p role="alert" className="error">{error}</p>}
    <div className={'dash-grid'+(busy?' busy':'')}>{sections.map((section,index)=>section.type==='biostatus'
      ?<BiometricStatus key={key+index} section={section} open={openList} grant={grant} month={shown?.month||asked} site={site} kind={kind} refresh={refresh}/>
      :<Part key={key+index} section={section} open={openList}/>)}</div>
    {key==='approvals'&&(canApprove?<Approvals grant={grant} actor={actor} notice={notice}/>:<p className="dash-note">Approval Management access is required to decide approvals from here.</p>)}
    {open&&<Drill key={JSON.stringify(open.spec)} grant={grant} first={open.spec} from={tab} month={shown?.month||asked} site={payroll||serial?'':site} kind={serial?'all':kind} drill={open.drill} close={close}/>}
  </div>;
}

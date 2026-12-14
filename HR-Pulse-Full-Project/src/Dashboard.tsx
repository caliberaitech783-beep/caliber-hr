import {useEffect,useMemo,useState} from 'react';
import {Download,RefreshCw,X} from 'lucide-react';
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
   is worked out by HR Pulse's server (server/dashboard.mjs) and this file only draws the parts it is given: tiles,
   tables, lists, bars. A click on a number that has people or records behind it lists them. The Payroll tab is read
   from Pulse-II by the server as the person working; nothing of Pulse-II is shown in a frame here. The framed page
   is still under Payroll Management › Payroll Dashboard. Working now (WorkingNow) stays under the tabs. */
export const DASHBOARD_TABS=[['overview','Overview'],['people','People'],['attendance','Attendance'],['leave','Leave & Requests'],['payroll','Payroll'],
  ['approvals','Approvals'],['documents','Documents'],['hiring','Hiring & Training'],['mess-assets','Mess & Assets'],['system','System']] as const;
export type DashboardView=typeof DASHBOARD_TABS[number][1];
export const dashboardTabs:readonly DashboardView[]=DASHBOARD_TABS.map(([,label])=>label);
/** The tabs a login is offered: Payroll with Payroll Management, System for a login at Admin level (the server decides again). */
export const dashboardTabsFor=(payroll:boolean,system:boolean):DashboardView[]=>dashboardTabs.filter(label=>(label!=='Payroll'||payroll)&&(label!=='System'||system));
export const DASHBOARD_REFRESH_MS=5*60_000;

type Cell=string|number|null|undefined;
type ListSpec=Record<string,string>;
type Item={label:string;value?:Cell;note?:string;tone?:string;list?:ListSpec;text?:string;sub?:string};
type Column={key:string;label:string;num?:boolean};
type Row={[key:string]:unknown;list?:ListSpec;tone?:string;label?:string;cells?:(number|null)[]};
type Section={type:string;title?:string;note?:string;width?:string;empty?:string;items?:Item[];columns?:(Column|string)[];rows?:Row[];
  total?:Record<string,Cell>|null;toneKey?:string;text?:string;kept?:boolean;drill?:[string,string][]};
type Board={tab?:string;asOf?:string;month?:string;months?:{key:string;label:string}[];sites?:{id:string;name:string}[];site?:string;tabs?:{key:string;label:string}[];sections?:Section[]};
type Listing={title:string;columns:Column[];rows:Record<string,Cell>[];total:number;note?:string};

const show=(value:unknown):string=>value===null||value===undefined?'':typeof value==='number'?value.toLocaleString('en-IN'):String(value);
/* What a heading sorts by: a rupee figure and a percentage as numbers, a date written 14-12-2026 as its day. */
function sortValue(value:unknown){
  if(typeof value!=='string')return value??'';
  if(/^₹/.test(value))return Number(value.replace(/[^0-9.-]/g,''))||0;
  if(/^\d+(\.\d+)?%$/.test(value))return Number(value.slice(0,-1));
  const day=value.match(/^(\d{2})-(\d{2})-(\d{4})(.*)$/);
  return day?`${day[3]}-${day[2]}-${day[1]}${day[4]}`:value;
}
const widthOf=(section:Section)=>'dash-part dash-'+(section.width||(['list','meter','steps','alerts','bars','missing'].includes(section.type)?'half':'full'));

function BoardTable({section,open}:{section:Section;open:(spec:ListSpec)=>void}){
  const columns=(section.columns||[]) as Column[],rows=section.rows||[];
  const {sorted,sort,onSort}=useTableSort(rows,(row,key)=>sortValue(row[key]));
  if(!rows.length)return <p className="empty">{section.empty||'Nothing to show.'}</p>;
  const cell=(row:Row,column:Column,index:number)=>{
    const value=show(row[column.key]);
    if(index===0&&row.list)return <button type="button" className="dash-link" onClick={()=>open(row.list!)}>{value}</button>;
    if(column.key===section.toneKey&&row.tone&&value!=='')return <span className={'dash-pill '+row.tone}>{value}</span>;
    return value;
  };
  return <div className="table-scroll"><table className="dash-table"><thead><tr>{columns.map(column=><SortableHeader key={column.key} className={column.num?'num':''} label={column.label} sortKey={column.key} sort={sort} onSort={onSort}/>)}</tr></thead>
    <tbody>{sorted.map((row,index)=><tr key={index}>{columns.map((column,place)=><td key={column.key} className={column.num?'num':''}>{cell(row,column,place)}</td>)}</tr>)}</tbody>
    {section.total&&<tfoot><tr>{columns.map(column=><td key={column.key} className={column.num?'num':''}>{show(section.total![column.key])}</td>)}</tr></tfoot>}
  </table></div>;
}

function Part({section,open}:{section:Section;open:(spec:ListSpec)=>void}){
  const items=section.items||[],largest=Math.max(1,...items.map(item=>Number(item.value)||0));
  const value=(item:Item)=>item.list&&item.value!=='—'?<button type="button" className={'dash-link '+(item.tone||'')} onClick={()=>open(item.list!)}>{show(item.value)}</button>:<b className={item.tone||''}>{show(item.value)}</b>;
  if(section.type==='tiles')return <div className="dash-tiles">{items.map(item=>{
    const body=<><span>{item.label}</span><strong>{show(item.value)}</strong><small className={item.tone||''}>{item.note}</small></>;
    return item.list&&item.value!=='—'?<button type="button" key={item.label} className="dash-tile" onClick={()=>open(item.list!)}>{body}</button>:<div key={item.label} className="dash-tile">{body}</div>;
  })}</div>;
  const inside=()=>{
    if(section.type==='table')return <BoardTable section={section} open={open}/>;
    if(section.type==='missing')return <p className={section.kept===false?'dash-not-kept':'dash-not-read'}>{section.text}</p>;
    if(section.type==='heat'){
      const rows=section.rows||[];
      if(!rows.length)return <p className="empty">{section.empty||'Nothing to show.'}</p>;
      return <div className="table-scroll"><table className="dash-heat" data-smart-print="off"><thead><tr><th>Site</th>{((section.columns||[]) as string[]).map(day=><th key={day}>{day}</th>)}</tr></thead>
        <tbody>{rows.map(row=><tr key={row.label}><th>{row.label}</th>{(row.cells||[]).map((cell,index)=><td key={index} className={cell===null?'':cell<70?'bad':cell<82?'warn':'good'}>{cell===null?'':cell}</td>)}</tr>)}</tbody></table></div>;
    }
    if(!items.length)return <p className="empty">{section.empty||'Nothing to show.'}</p>;
    if(section.type==='list')return <ul className="dash-list">{items.map(item=><li key={item.label}><span>{item.label}{item.note&&<small>{item.note}</small>}</span>{value(item)}</li>)}</ul>;
    if(section.type==='meter')return <ul className="dash-meter">{items.map(item=><li key={item.label}><span title={item.label}>{item.label}</span><i><em style={{width:Math.round((Number(item.value)||0)/largest*100)+'%'}}/></i>{value(item)}</li>)}</ul>;
    if(section.type==='bars')return <div className="dash-bars" role="img" aria-label={section.title}>{items.map((item,index)=><div key={index}><b>{show(item.value)}</b><i style={{height:Math.max(2,Math.round((Number(item.value)||0)/largest*100))+'%'}}/><span>{item.label}</span></div>)}</div>;
    if(section.type==='steps')return <div className="dash-steps">{items.map(item=>{const body=<><b>{show(item.value)}</b>{item.label}</>;
      return item.list?<button type="button" key={item.label} className={'dash-step '+(item.tone||'')} onClick={()=>open(item.list!)}>{body}</button>:<div key={item.label} className={'dash-step '+(item.tone||'')}>{body}</div>;})}</div>;
    if(section.type==='alerts')return <ul className="dash-alerts">{items.map((item,index)=><li key={index} className={item.tone||''}><b>{item.text}</b>{item.sub&&<small>{item.sub}</small>}</li>)}</ul>;
    return null;
  };
  return <section className={'data-card '+widthOf(section)}>{section.title&&<h2>{section.title}</h2>}{inside()}{section.note&&<p className="dash-note">{section.note}</p>}</section>;
}

/* The people or records behind one number. For a site of the Payroll tab the same box offers the site's other lists. */
function ListBox({grant,spec,month,site,drill,close}:{grant:string;spec:ListSpec;month:string;site:string;drill?:[string,string][];close:()=>void}){
  const [current,setCurrent]=useState(spec),[data,setData]=useState<Listing|null>(null),[error,setError]=useState(''),[find,setFind]=useState('');
  useEffect(()=>{
    let active=true;setData(null);setError('');
    api<Listing>(grant,`dashboard/list?list=${encodeURIComponent(JSON.stringify(current))}&month=${encodeURIComponent(month)}&site=${encodeURIComponent(site)}`,'GET',undefined,45000)
      .then(answer=>{if(active)setData(answer&&Array.isArray(answer.rows)?answer:{title:'List',columns:[],rows:[],total:0});}).catch(problem=>{if(active)setError((problem as Error).message);});
    return()=>{active=false;};
  },[grant,current,month,site]);
  useEffect(()=>{const onKey=(event:KeyboardEvent)=>{if(event.key==='Escape')close();};window.addEventListener('keydown',onKey);return()=>window.removeEventListener('keydown',onKey);},[close]);
  const needle=find.trim().toLowerCase();
  const rows=useMemo(()=>(data?.rows||[]).filter(row=>!needle||Object.values(row).some(value=>String(value??'').toLowerCase().includes(needle))),[data,needle]);
  const {sorted,sort,onSort}=useTableSort(rows,(row,key)=>sortValue(row[key]));
  const columns=data?.columns||[];
  return <div className="dash-box-back" onClick={event=>{if(event.target===event.currentTarget)close();}}>
    <div className="dash-box" role="dialog" aria-modal="true" aria-label={data?.title||'List'}>
      <div className="dash-box-head"><h2>{data?.title||'Reading…'}</h2><button type="button" className="icon-button" aria-label="Close" onClick={close}><X/></button></div>
      {current.k==='pay'&&drill&&<div className="module-tabs" role="group" aria-label="Lists of this site">{drill.map(([key,label])=><button key={key} type="button" className={current.list===key?'selected':''} aria-pressed={current.list===key} onClick={()=>setCurrent({...current,list:key})}>{label}</button>)}</div>}
      {error?<p role="alert" className="error">{error}</p>:!data?<p role="status">Reading the list…</p>:<>
        <div className="dash-box-tools"><input type="search" aria-label="Search in this list" placeholder="Search in this list…" value={find} onChange={event=>setFind(event.target.value)}/>
          <span>{needle?`${rows.length} of ${data.total}`:`${data.total} in all`}</span>
          <button type="button" disabled={!rows.length} onClick={()=>void downloadExcel('dashboard-list.xlsx',columns.map(column=>column.label),sorted.map(row=>Object.fromEntries(columns.map(column=>[column.label,row[column.key]??'']))))}><Download/>Export to Excel</button></div>
        {rows.length?<div className="table-scroll dash-box-table"><table className="dash-table" data-smart-print="off"><thead><tr>{columns.map(column=><SortableHeader key={column.key} className={column.num?'num':''} label={column.label} sortKey={column.key} sort={sort} onSort={onSort}/>)}</tr></thead>
          <tbody>{sorted.map((row,index)=><tr key={index}>{columns.map(column=><td key={column.key} className={column.num?'num':''}>{show(row[column.key])}</td>)}</tr>)}</tbody></table></div>:<p className="empty">Nothing in this list.</p>}
        {data.note&&<p className="dash-note">{data.note}</p>}
      </>}
    </div>
  </div>;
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
  const offered=dashboardTabsFor(payrollView,systemView),shown=board?.tab===key?board:null,sections=shown?.sections||[];
  const drill=sections.find(section=>section.drill)?.drill;
  return <>
    <div className="module-tabs" role="group" aria-label="Dashboard views">
      {offered.map(label=><button key={label} type="button" className={tab===label?'selected':''} aria-pressed={tab===label} onClick={()=>select(label)}>{label}</button>)}
    </div>
    <WorkingNow grant={grant}/>
    <div className="dash-bar">
      <label>Month<select value={shown?.month||asked} onChange={event=>(payroll?setPayMonth:setMonth)(event.target.value)}>{(shown?.months||[]).map(one=><option key={one.key} value={one.key}>{one.label}</option>)}</select></label>
      {!payroll&&(shown?.sites?.length||0)>1&&<label>Site<select value={site} onChange={event=>setSite(event.target.value)}><option value="">All my sites</option>{shown!.sites!.map(one=><option key={one.id} value={one.id}>{one.name}</option>)}</select></label>}
      <button type="button" onClick={()=>setRefresh(value=>value+1)} disabled={busy}><RefreshCw/>Refresh</button>
      <span className="dash-as-of" role="status">{busy?'Reading…':shown?.asOf?`As of ${shown.asOf}`:''}</span>
    </div>
    {error&&<p role="alert" className="error">{error}</p>}
    <div className={'dash-grid'+(busy?' busy':'')}>{sections.map((section,index)=><Part key={key+index} section={section} open={spec=>setOpen({spec,drill:spec.k==='pay'?drill:undefined})}/>)}</div>
    {key==='approvals'&&(canApprove?<Approvals grant={grant} actor={actor} notice={notice}/>:<p className="dash-note">Approval Management access is required to decide approvals from here.</p>)}
    {open&&<ListBox key={JSON.stringify(open.spec)} grant={grant} spec={open.spec} month={shown?.month||asked} site={payroll?'':site} drill={open.drill} close={()=>setOpen(null)}/>}
  </>;
}

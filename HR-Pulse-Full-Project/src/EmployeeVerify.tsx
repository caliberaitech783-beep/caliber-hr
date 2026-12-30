import {useEffect,useState} from 'react';
import {Search} from 'lucide-react';
import type {Approval} from './Modules';
import {SortableHeader,NO_SORT,nextSort} from './sorting/SortableHeader';
import SmartPrintToolbar from './smartPrint/SmartPrintToolbar';
import {applySettings,defaultSettings,type SpRow} from './smartPrint/smartPrintModel';
import {readCurrent,writeCurrent,writeSearch,SETTINGS_EVENT} from './smartPrint/smartPrintStore';
import {setColumnSource,COLUMN_FILTER_EVENT} from './smartPrint/columnFilter';
import './employee-verify.css';

export type Rejection={actor:string;name?:string;designation?:string;step?:string;stage:number;comments:string;at:string;kind?:string};
/* Owner, 30 Dec 2026: a rejection is "Sent back for correction" (Resubmit open) or "Candidate rejected" (blocked 3 months, then the Directors' OTP). */
const kindText=(h?:Rejection)=>h?.kind==='candidate'?'Candidate rejected: blocked, Directors\' OTP needed · ':h?.kind==='correction'?'Sent back for correction · ':'';
type Tab='PENDING'|'REJECTED';
type Props={
  rows:Approval[];actor:string;loading:boolean;tab:Tab;changeTab:(tab:Tab)=>void;
  site:(a:Approval)=>string;date:(value?:string)=>string;stage:(a:Approval)=>string;
  designation:(a:Approval)=>string;review:(a:Approval)=>void;
};
const labels={
  PENDING:['Record','Site Name','Submitted By','Submission Date and Time (IST)','Stage / approver','Designation'],
  REJECTED:['Record','Site Name','Rejection reason','Rejected by','Approver designation / role','Rejected on (IST)','Submitted By','Submission Date and Time (IST)','Designation']
};
const pageSize=50;
const latest=(row:Approval):Rejection|undefined=>row.rejections?.[0]||[...(row.history||[])].reverse().find(h=>h.decision==='REJECTED');
const rejectedAt=(row:Approval)=>latest(row)?.at||row.updated_at;

export default function EmployeeVerify({rows,actor,loading,tab,changeTab,site,date,stage,designation,review}:Props){
  const [pages,setPages]=useState({PENDING:1,REJECTED:1});
  const [,refresh]=useState(0);
  const rejected=tab==='REJECTED',label=rejected?'Rejected':'Pending',list='employee-verify-'+tab.toLowerCase();
  const columns=labels[tab].map((label,i)=>({key:'c'+i,label}));
  const settings=readCurrent(list,columns)||defaultSettings(columns);
  const [typed,setTyped]=useState<Record<Tab,string>>({PENDING:'',REJECTED:''});
  const search=typed[tab].trim().replace(/\s+/g,' ')===settings.search?typed[tab]:settings.search;
  const setPage=(n:number)=>setPages(old=>({...old,[tab]:n}));
  const records=rows.filter(row=>row.state===tab);
  if(rejected)records.sort((a,b)=>(Date.parse(rejectedAt(b)||'')||0)-(Date.parse(rejectedAt(a)||'')||0));
  const lines:SpRow[]=records.map(row=>{
    const h=latest(row);
    const role=h?.designation||h?.step||row.approval_steps?.[(h?.stage||row.stage+1)-1]?.label||'—';
    const cells=[row.code+' · '+row.name,site(row),
      ...(rejected?[kindText(h)+(h?.comments||'Reason not recorded'),h?.name||h?.actor||'—',role,date(rejectedAt(row))]:[]),
      row.requested_by,date(row.created_at),...(rejected?[]:[stage(row)]),designation(row)];
    return Object.fromEntries(cells.map((value,i)=>['c'+i,value]));
  });
  const byLine=new Map(lines.map((line,i)=>[line,records[i]]));
  const matched=applySettings(lines,columns,settings);
  const pagesCount=Math.max(1,Math.ceil(matched.length/pageSize)),page=Math.min(pages[tab],pagesCount),start=(page-1)*pageSize;
  const sort=settings.sort?{key:settings.sort.key,direction:settings.sort.dir}:NO_SORT;
  function sortBy(key:string){
    const next=nextSort(sort,key);
    writeCurrent(list,{...settings,sort:next.key?{key:next.key,dir:next.direction}:null,then:[]});
  }
  useEffect(()=>{
    function changed(event:Event){if((event as CustomEvent).detail===list){setPages(old=>({...old,[tab]:1}));refresh(n=>n+1)}}
    window.addEventListener(SETTINGS_EVENT,changed);
    return ()=>window.removeEventListener(SETTINGS_EVENT,changed);
  },[list,tab]);
  useEffect(()=>{
    setColumnSource(list,{filters:settings.filters,rows:async()=>lines,put:filters=>writeCurrent(list,{...settings,filters})});
    return ()=>setColumnSource(list,null);
  });
  const filterKey=JSON.stringify(settings.filters);
  useEffect(()=>{window.dispatchEvent(new Event(COLUMN_FILTER_EVENT))},[list,filterKey,loading]);
  const title='Employee Verify · '+label;
  return <>
    <div className="verify-switch" role="group" aria-label="Employee form status">
      {(['PENDING','REJECTED'] as const).map(key=><button key={key} type="button" aria-pressed={tab===key} onClick={()=>changeTab(key)}>
        {key==='PENDING'?'Pending':'Rejected'} <span>{rows.filter(row=>row.state===key).length}</span>
      </button>)}
    </div>
    {loading?<p role="status">Loading approvals…</p>:<>
      <div className="verify-tools">
        <label><Search aria-hidden="true"/><input type="search" aria-label={'Smart Search in '+label} placeholder="Smart Search…" value={search} maxLength={200}
          onChange={e=>{const value=e.target.value;setTyped(old=>({...old,[tab]:value}));writeSearch(list,value)}}/></label>
        <SmartPrintToolbar key={list} list={list} title={title} columns={columns} read={()=>({columns,rows:lines})}/>
      </div>
      <div className="table-scroll" role="region" aria-label={title} tabIndex={0}>
        <table key={list} className="approval-table verify-table" data-smart-print="manual" data-column-source={list}>
          <thead><tr>{columns.map(c=><SortableHeader key={c.key} scope="col" label={c.label} sortKey={c.key} sort={sort} onSort={sortBy}/>)}<th scope="col">Action</th></tr></thead>
          <tbody>{matched.slice(start,start+pageSize).map(line=>{
            const row=byLine.get(line)!;
            return <tr key={row.id}>
              <td className="approval-record"><strong>{row.code}</strong><span>{row.name}</span></td>
              {columns.slice(1).map(c=><td key={c.key} className={rejected&&c.key==='c2'?'verify-reason':undefined}>{line[c.key]}</td>)}
              <td><button type="button" onClick={()=>review(row)}>{rejected?(row.requested_by===actor?'Correct & Resubmit':'View'):'Review'}</button></td>
            </tr>;
          })}</tbody>
        </table>
      </div>
      {!matched.length&&<div className="empty">{records.length?'No matches. Clear search or filters.':'No '+label.toLowerCase()+' forms.'}</div>}
      <div className="pagination verify-pages">
        <span aria-live="polite">{matched.length?start+1:0}–{Math.min(start+pageSize,matched.length)} of {matched.length} · Page {page} of {pagesCount}</span>
        <button disabled={page<=1} onClick={()=>setPage(page-1)}>Previous</button>
        <button disabled={page>=pagesCount} onClick={()=>setPage(page+1)}>Next</button>
      </div>
    </>}
  </>;
}

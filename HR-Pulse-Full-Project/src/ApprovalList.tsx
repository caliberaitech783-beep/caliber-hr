/* Leave, OD and Gate Pass approvals (owner, 12 Dec 2026, from the preview: "Yes, build it"): counts, filters, one line per
   request with the ones waiting for this login first, and Approve / Reject of ticked leave and OD lines. A line at an OTP
   step or at the leave flow's last step (charge handed over) is opened one at a time, as are all gate passes. */
import {Fragment,useEffect,useState} from 'react';
import {matchesSmartSearch} from '../server/smart-search.mjs';
import {api,type Lookup} from './api';
import {approvalActionLabel,approvalProgress,progressView,ProgressSteps,type ApprovalRow} from './RequestProgress';
import {SortableHeader,useTableSort} from './sorting/SortableHeader';
import {day,requestNoun,type ListKind} from './LeaveRequestList';
import './leaveRequestList.css';
import {siteChoices} from './offeredSites';

export type ApprovalLine=ApprovalRow&{version:number;telegram_flow?:boolean;approval_steps?:{stage:number;label:string;approvers:string[];otp?:boolean}[]};

type Props<T>={kind:ListKind;rows:T[];actor:string;grant:string;notice:(s:string)=>void;done:()=>Promise<void>;onReview:(row:T)=>void};

const stepsOf=(a:ApprovalLine)=>a.approval_steps?.length?a.approval_steps:a.approvers.map(actor=>({stage:1,label:'Approval',approvers:[actor],otp:false}));
const shortLabel=(label:string)=>String(label||'Approval').split(/\s+[—–-]\s+/)[0].trim()||'Approval';

export default function ApprovalList<T extends ApprovalLine>({kind,rows,actor,grant,notice,done,onReview}:Props<T>){
  const leave=kind==='leaveRequests',od=kind==='outDutyRequests',gate=kind==='gatePasses';
  const[lookups,setLookups]=useState<Lookup[]>([]);
  const[search,setSearch]=useState(''),[status,setStatus]=useState(''),[site,setSite]=useState(''),[from,setFrom]=useState(''),[to,setTo]=useState('');
  const[ticked,setTicked]=useState<string[]>([]),[open,setOpen]=useState(''),[asking,setAsking]=useState<''|'APPROVED'|'REJECTED'>(''),[reason,setReason]=useState(''),[sent,setSent]=useState<number|null>(null),[failures,setFailures]=useState<string[]>([]);
  // A reloaded list starts with nothing ticked or open (reset while rendering, so an early click is never undone).
  const[shown,setShown]=useState(rows);
  if(shown!==rows){setShown(rows);setTicked([]);setOpen('');}
  /* Names of sites, employee codes and leave types; without them the list still works. */
  useEffect(()=>{let live=true;api<Lookup[]>(grant,'lookups').then(list=>{if(live&&Array.isArray(list))setLookups(list.filter(item=>item?.kind));}).catch(()=>{});return()=>{live=false;};},[grant]);

  const byId=new Map(lookups.map(item=>[item.id,item]));
  const mine=(a:T)=>a.state==='PENDING'&&a.requested_by!==actor&&!!stepsOf(a)[a.stage]?.approvers.includes(actor);
  const bulk=(a:T)=>!gate&&mine(a)&&!stepsOf(a)[a.stage]?.otp&&!(a.telegram_flow&&a.stage===stepsOf(a).length-1);
  const nameOf=(a:T)=>String((leave?a.data.employeeName:a.data.name)||byId.get(String(a.data.employeeId||''))?.name||a.name||a.code);
  const codeOf=(a:T)=>byId.get(String(a.data.employeeId||''))?.code||'';
  const startOf=(a:T)=>String((leave?a.data.fromDate:od?a.data.outDutyDate:a.data.passDate)||'');
  const endOf=(a:T)=>String((gate?a.data.passDate:a.data.toDate)||startOf(a));
  const thirdOf=(a:T)=>leave?Number(a.data.days)||0:od?[a.data.dutyType==='VTC training'?'VTC training':'',String(a.data.visitLocation||'')].filter(Boolean).join(' · '):`${a.data.outTime||'—'} → ${a.data.returnTime||'—'}`;

  const waiting=rows.filter(mine);
  const count=(test:(a:T)=>boolean)=>rows.filter(test).length;
  const tiles:[string,number][]=gate
    ?[['Approve',waiting.filter(a=>a.stage===0).length],['Record gate out',waiting.filter(a=>a.stage===1).length],['Record back in',waiting.filter(a=>a.stage===2).length],['Completed',count(a=>a.state==='APPROVED')],['Rejected',count(a=>a.state==='REJECTED')]]
    :[['Waiting for me',waiting.length],['Submitted by me',count(a=>a.state==='PENDING'&&a.requested_by===actor)],['Approved',count(a=>a.state==='APPROVED')],['Rejected',count(a=>a.state==='REJECTED')]];

  const filtered=rows.filter(a=>matchesSmartSearch(search,a.code,a.name,nameOf(a),codeOf(a))
    &&(!status||(status==='MINE'?mine(a):a.state===status))&&(!site||a.data.siteId===site)&&(!from||endOf(a)>=from)&&(!to||!!startOf(a)&&startOf(a)<=to))
    .sort((a,b)=>Number(mine(b))-Number(mine(a)));
  const siteIds=[...new Set(rows.map(a=>String(a.data.siteId||'')).filter(Boolean))];
  const today=new Date(),month=`${today.getFullYear()}-${String(today.getMonth()+1).padStart(2,'0')}`;
  const monthStart=`${month}-01`,monthEnd=`${month}-${new Date(today.getFullYear(),today.getMonth()+1,0).getDate()}`,thisMonth=from===monthStart&&to===monthEnd;

  const{sorted,sort,onSort}=useTableSort(filtered,(a,key)=>key==='employee'?nameOf(a):key==='dates'?startOf(a):key==='third'?thirdOf(a):a.state);
  const selectable=filtered.filter(bulk),chosen=selectable.filter(a=>ticked.includes(a.id)),busy=sent!==null;

  async function decideChosen(decision:'APPROVED'|'REJECTED'){
    const list=chosen,comments=reason.trim();setAsking('');setReason('');setFailures([]);
    const failed:string[]=[],otp:string[]=[];let ok=0;
    for(const[index,a]of list.entries()){
      setSent(index);
      try{const result=await api<{otpSentTo?:string[]}>(grant,`approvals/${a.id}/decision`,'POST',{version:a.version,decision,comments,chargeEmployeeId:''});ok++;if(result?.otpSentTo)otp.push(a.code);}
      catch(problem){failed.push(`${[codeOf(a),nameOf(a)].filter(Boolean).join(' · ')}: ${(problem as Error).message}`);}
    }
    setSent(null);setFailures(failed);
    notice(`${ok} ${decision==='APPROVED'?'approved':'rejected'}${failed.length?`, ${failed.length} not done`:''}${otp.length?`. The Directors got an OTP on Telegram for ${otp.length}`:''}`);
    await done();
  }

  return <div className="leave-list">
    <dl className="leave-counts" aria-label="Approvals by stage">{tiles.map(([label,n])=><div key={label}><dt>{label}</dt><dd>{n.toLocaleString('en-IN')}</dd></div>)}</dl>
    <div className="filter-bar">
      <input type="search" className="leave-search" data-smart-search aria-label="Search approvals" placeholder="Search code or name" value={search} onChange={e=>setSearch(e.target.value)}/>
      <select aria-label="Filter by status" value={status} onChange={e=>setStatus(e.target.value)}><option value="">All statuses</option><option value="MINE">Waiting for me</option><option value="PENDING">Pending</option><option value="APPROVED">{gate?'Completed':'Approved'}</option><option value="REJECTED">Rejected</option></select>
      <select aria-label="Site / Office" value={site} onChange={e=>setSite(e.target.value)}><option value="">All sites / offices</option>{siteChoices(siteIds,id=>({value:id,name:byId.get(id)?.name||id,code:byId.get(id)?.code}),site).map(x=><option key={x.value} value={x.value}>{x.label}</option>)}</select>
      <label>From<input type="date" value={from} onChange={e=>setFrom(e.target.value)}/></label><label>To<input type="date" value={to} onChange={e=>setTo(e.target.value)}/></label>
      <button type="button" className="leave-month" aria-pressed={thisMonth} onClick={()=>{setFrom(thisMonth?'':monthStart);setTo(thisMonth?'':monthEnd);}}>This month</button>
    </div>
    {failures.length>0&&<div className="error" role="alert"><b>Not done:</b><ul>{failures.map((message,i)=><li key={i}>{message}</li>)}</ul></div>}
    {busy&&<p role="status" className="leave-bulk">Saving {sent+1} of {chosen.length||sent+1}…</p>}
    {!busy&&chosen.length>0&&<div className="leave-bulk"><span>{chosen.length} selected</span><span>
      <button type="button" onClick={()=>setAsking('APPROVED')}>Approve selected ({chosen.length})</button>
      <button type="button" onClick={()=>{setReason('');setAsking('REJECTED');}}>Reject selected ({chosen.length})</button>
    </span></div>}
    {!filtered.length?<div className="empty"><p>No request matches these filters.</p></div>:<div className="leave-table-wrap"><table className="leave-table">
      <thead><tr>
        {!gate&&<th className="leave-tick">{selectable.length>0&&<input type="checkbox" aria-label="Select all waiting for me" disabled={busy} checked={chosen.length===selectable.length} onChange={e=>setTicked(e.target.checked?selectable.map(a=>a.id):[])}/>}</th>}
        <SortableHeader label="Employee" sortKey="employee" sort={sort} onSort={onSort}/><SortableHeader label={gate?'Date':'Dates'} sortKey="dates" sort={sort} onSort={onSort}/><SortableHeader label={leave?'Days':od?'Place / duty':'Out → back'} sortKey="third" sort={sort} onSort={onSort}/><SortableHeader label="Stage" sortKey="status" sort={sort} onSort={onSort}/><th scope="col" className="row-action-heading">Action</th>
      </tr></thead>
      <tbody>{sorted.map(a=>{
        const view=progressView(a.state,approvalProgress(a)),step=stepsOf(a)[a.stage],own=mine(a),who=[codeOf(a),nameOf(a)].filter(Boolean).join(' · '),expanded=open===a.id;
        const word=a.state==='PENDING'&&step?`With ${shortLabel(step.label)}`:gate&&a.state==='APPROVED'?'Completed':a.state.charAt(0)+a.state.slice(1).toLowerCase();
        const detail=leave?[codeOf(a),byId.get(String(a.data.leaveTypeId||''))?.name]:[a.code,codeOf(a),gate?String(a.data.passType||''):''];
        return <Fragment key={a.id}>
          <tr aria-label={`${a.code}: ${view.summary}`} className={own?'leave-mine':undefined}>
            {!gate&&<td className="leave-tick">{bulk(a)&&<input type="checkbox" aria-label={`Select ${who}`} disabled={busy} checked={ticked.includes(a.id)} onChange={e=>setTicked(current=>e.target.checked?[...current,a.id]:current.filter(id=>id!==a.id))}/>}</td>}
            <td><b>{nameOf(a)}</b><small>{detail.filter(Boolean).join(' · ')}</small></td>
            <td>{gate?day(a.data.passDate):`${day(startOf(a))} → ${day(a.data.toDate)}`}</td>
            <td>{thirdOf(a)||'—'}{gate&&a.data.purpose?<small>{String(a.data.purpose)}</small>:null}</td>
            <td><button type="button" className="leave-status" aria-expanded={expanded} title="Show approval steps" onClick={()=>setOpen(expanded?'':a.id)}><span className={'request-progress-summary tone-'+view.tone}>{word}</span></button>{a.state==='PENDING'&&step&&<small>{own?'Waiting for you':`Waiting for ${step.approvers.join(' / ')}`}</small>}</td>
            <td><div className="leave-actions row-actions"><button type="button" className={own?'primary':''} disabled={busy} onClick={()=>onReview(a)}>{own?approvalActionLabel(a):'Review'}</button></div></td>
          </tr>
          {expanded&&<tr className="leave-steps">{!gate&&<td/>}<td colSpan={5}><ProgressSteps steps={view.steps}/></td></tr>}
        </Fragment>;})}</tbody>
    </table></div>}
    {asking&&<div className="modal-backdrop"><section className="modal small-modal" role="dialog" aria-modal="true" aria-labelledby="bulk-decide-title">
      <h2 id="bulk-decide-title">{asking==='APPROVED'?'Approve':'Reject'} {chosen.length} {requestNoun(kind,chosen.length)}?</h2>
      {asking==='APPROVED'?<p>Each one moves to its next step.</p>:<label className="comments-label">Reason for rejecting (saved on each one)<textarea maxLength={2000} value={reason} onChange={e=>setReason(e.target.value)}/></label>}
      <div className="form-actions"><button onClick={()=>setAsking('')}>Cancel</button><button className="primary" disabled={asking==='REJECTED'&&!reason.trim()} onClick={()=>void decideChosen(asking)}>{asking==='APPROVED'?'Approve all':'Reject all'}</button></div>
    </section></div>}
  </div>;
}

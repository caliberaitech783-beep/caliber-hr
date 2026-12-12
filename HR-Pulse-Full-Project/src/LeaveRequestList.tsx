/* Leave Request list (owner, 12 Dec 2026, from the preview: "Yes, build it"): status counts, one line per request and
   submit / delete of ticked lines. The approval step bar of a line opens from its status. */
import {Fragment,useState,type ReactNode} from 'react';
import {api,type Lookup,type RecordRow} from './api';
import {ProgressSteps,progressView} from './RequestProgress';
import {SortableHeader,useTableSort} from './sorting/SortableHeader';
import './leaveRequestList.css';

export type LeaveCounts={draft:number;approved:number;rejected:number;cancelled:number;pending:{step:string;n:number}[]};

export function LeaveCountTiles({counts}:{counts:LeaveCounts}){
  const tiles:[string,number][]=[['Draft',counts.draft],...(counts.pending.length?counts.pending.map(p=>[p.step?`At ${p.step}`:'Pending',p.n] as [string,number]):[['Pending',0] as [string,number]]),['Approved',counts.approved],['Rejected',counts.rejected],['Cancelled',counts.cancelled]];
  return <dl className="leave-counts" aria-label="Leave requests by stage">{tiles.map(([label,n])=><div key={label}><dt>{label}</dt><dd>{n.toLocaleString('en-IN')}</dd></div>)}</dl>;
}

const day=(value:unknown)=>{const s=String(value||'');return /^\d{4}-\d{2}-\d{2}$/.test(s)?s.slice(8,10)+'-'+s.slice(5,7)+'-'+s.slice(0,4):s||'—';};

/** The status word of a line and, under it, where the request is. */
function statusOf(row:RecordRow){
  const view=progressView(row.status,row.progress),steps=row.progress?.steps||[],stage=row.progress?.stage||0;
  const word=row.status.charAt(0)+row.status.slice(1).toLowerCase();
  const where=row.status==='DRAFT'?'Not submitted':row.status==='PENDING'?(steps[stage]?`With ${steps[stage].label}`:'Waiting for approval'):row.status==='REJECTED'&&steps[stage-1]?`At ${steps[stage-1].label}`:row.status==='APPROVED'&&steps.length?`By ${steps[steps.length-1].label}`:'';
  return {view,word,where};
}

type Props={rows:RecordRow[];byId:Map<string,Lookup>;loading:boolean;grant:string;notice:(s:string)=>void;done:()=>Promise<void>;
  canSubmit:(row:RecordRow)=>boolean;canDelete:(row:RecordRow)=>boolean;onDelete:(rows:RecordRow[])=>void;actions:(row:RecordRow)=>ReactNode};

export default function LeaveRequestList({rows,byId,loading,grant,notice,done,canSubmit,canDelete,onDelete,actions}:Props){
  const[ticked,setTicked]=useState<string[]>([]),[open,setOpen]=useState(''),[confirming,setConfirming]=useState(false),[sent,setSent]=useState<number|null>(null),[failures,setFailures]=useState<string[]>([]);
  // A reloaded list starts with nothing ticked or open (reset while rendering, so an early click is never undone).
  const[shown,setShown]=useState(rows);
  if(shown!==rows){setShown(rows);setTicked([]);setOpen('');}

  const codeOf=(row:RecordRow)=>byId.get(String(row.data.employeeId||''))?.code||'';
  const nameOf=(row:RecordRow)=>String(row.data.employeeName||byId.get(String(row.data.employeeId||''))?.name||row.name||row.code);
  const{sorted,sort,onSort}=useTableSort(rows,(row,key)=>key==='employee'?nameOf(row):key==='dates'?String(row.data.fromDate||''):key==='days'?Number(row.data.days)||0:row.status);

  const selectable=rows.filter(row=>canSubmit(row)||canDelete(row));
  const chosen=rows.filter(row=>ticked.includes(row.id)),submitting=chosen.filter(canSubmit),deleting=chosen.filter(canDelete);
  const busy=sent!==null;

  async function submitChosen(){
    setConfirming(false);setFailures([]);
    const failed:string[]=[];let ok=0;
    for(const[index,row]of submitting.entries()){
      setSent(index);
      try{await api(grant,`records/leaveRequests/${row.id}/submit`,'POST',{version:row.version});ok++;}
      catch(problem){failed.push(`${[codeOf(row),nameOf(row)].filter(Boolean).join(' · ')}: ${(problem as Error).message}`);}
    }
    setSent(null);setFailures(failed);
    notice(`${ok} submitted for approval${failed.length?`, ${failed.length} not submitted`:''}`);
    await done();
  }

  return <div className="leave-list">
    {failures.length>0&&<div className="error" role="alert"><b>Not submitted:</b><ul>{failures.map((text,i)=><li key={i}>{text}</li>)}</ul></div>}
    {busy&&<p role="status" className="leave-bulk">Submitting {sent+1} of {submitting.length||sent+1}…</p>}
    {!busy&&chosen.length>0&&<div className="leave-bulk"><span>{chosen.length} selected</span><span>
      {submitting.length>0&&<button type="button" onClick={()=>setConfirming(true)}>Submit selected ({submitting.length})</button>}
      {deleting.length>0&&<button type="button" onClick={()=>onDelete(deleting)}>Delete selected ({deleting.length})</button>}
    </span></div>}
    {loading?<p role="status" className="empty">Loading records…</p>:rows.length===0?<div className="empty"><h3>No records found</h3><p>Try another search, status or filter, or add a record.</p></div>:<div className="leave-table-wrap"><table className="leave-table">
      <thead><tr>
        <th className="leave-tick">{selectable.length>0&&<input type="checkbox" aria-label="Select all on this page" disabled={busy} checked={chosen.length===selectable.length} onChange={event=>setTicked(event.target.checked?selectable.map(row=>row.id):[])}/>}</th>
        <SortableHeader label="Employee" sortKey="employee" sort={sort} onSort={onSort}/><SortableHeader label="Dates" sortKey="dates" sort={sort} onSort={onSort}/><SortableHeader label="Days" sortKey="days" sort={sort} onSort={onSort}/><SortableHeader label="Status" sortKey="status" sort={sort} onSort={onSort}/><th scope="col" className="row-action-heading">Actions</th>
      </tr></thead>
      <tbody>{sorted.map(row=>{const{view,word,where}=statusOf(row),who=[codeOf(row),nameOf(row)].filter(Boolean).join(' · '),type=byId.get(String(row.data.leaveTypeId||''))?.name||'',expanded=open===row.id;return <Fragment key={row.id}>
        <tr aria-label={`${who}: ${view.summary}`}>
          <td className="leave-tick">{(canSubmit(row)||canDelete(row))&&<input type="checkbox" aria-label={`Select ${who}`} disabled={busy} checked={ticked.includes(row.id)} onChange={event=>setTicked(current=>event.target.checked?[...current,row.id]:current.filter(id=>id!==row.id))}/>}</td>
          <td><b>{nameOf(row)}</b><small>{[codeOf(row),type].filter(Boolean).join(' · ')}</small>{row.data.__importDraft==='true'&&<small className="rfs-error">Needs review: {String(row.data.__importIssue)}</small>}</td>
          <td>{day(row.data.fromDate)} → {day(row.data.toDate)}</td>
          <td>{Number(row.data.days)||'—'}</td>
          <td>{view.steps.length>1?<button type="button" className="leave-status" aria-expanded={expanded} title="Show approval steps" onClick={()=>setOpen(expanded?'':row.id)}><span className={'request-progress-summary tone-'+view.tone}>{word}</span></button>:<span className={'request-progress-summary tone-'+view.tone}>{word}</span>}{where&&<small>{where}</small>}</td>
          <td><div className="leave-actions row-actions">{actions(row)}</div></td>
        </tr>
        {expanded&&<tr className="leave-steps"><td/><td colSpan={5}><ProgressSteps steps={view.steps}/></td></tr>}
      </Fragment>;})}</tbody>
    </table></div>}
    {confirming&&<div className="modal-backdrop"><section className="modal small-modal" role="dialog" aria-modal="true" aria-labelledby="leave-submit-title"><h2 id="leave-submit-title">Submit {submitting.length} leave request{submitting.length===1?'':'s'} for approval?</h2><p>Each one goes to its first approver. Editing is locked while approval is pending.</p><div className="form-actions"><button onClick={()=>setConfirming(false)}>Cancel</button><button className="primary" onClick={()=>void submitChosen()}>Confirm</button></div></section></div>}
  </div>;
}

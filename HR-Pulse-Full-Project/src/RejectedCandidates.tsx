/* Employee Management › Rejected Candidates (owner, 30 Dec 2026; server/candidate-block.mjs): one line a person, the
   latest rejection, and where the person stands: blocked for 3 months, the Directors' OTP needed, opened by the OTP,
   taken again. Joining forms rejected with nobody choosing "Reject the candidate" are listed as not blocked; a Director
   or the Regional HR may mark one "Candidate rejected". The table is a plain one, so the workspace gives it Smart
   Search, the column filters and Print/Export. The OTP itself is asked on the form, under the Aadhaar number. */
import {useEffect,useState} from 'react';
import {RefreshCw} from 'lucide-react';
import {api} from './api';
import {SortableHeader,useTableSort} from './sorting/SortableHeader';
import './modules.css';
import './candidate-gate.css';

type Status='blocked'|'otp'|'open'|'taken'|'notblocked';
type Row={key:string;id?:string;name:string;aadhaar:string;site:string;form:string;code:string;at:string;step:string;by:string;reason:string;times:number;until:string;untilText:string;status:Status;daysLeft:number;openedDay?:string;usedForm?:string;note?:string};
const CHIPS:[Status|'',string][]=[['','All'],['blocked','Inside 3 months'],['otp','3 months over'],['open','Opened by OTP'],['taken','Taken again'],['notblocked','Not blocked']];
const COLUMNS:[string,string][]=[['Candidate','name'],['Aadhaar','aadhaar'],['Site','site'],['Form','form'],['Form no.','code'],['Rejected on','at'],['Rejected by','step'],['Reason','reason'],['Times','times'],['Eligible from','until'],['Status','status']];
const when=(iso:string)=>iso?new Date(iso).toLocaleString('en-IN',{timeZone:'Asia/Kolkata',day:'2-digit',month:'short',year:'numeric',hour:'numeric',minute:'2-digit'}):'—';
export const statusText=(row:Row)=>row.status==='blocked'?`Inside 3 months · ${row.daysLeft} day${row.daysLeft===1?'':'s'} left · Directors' OTP`:row.status==='otp'?"3 months over · Regional HR's OTP"
 :row.status==='open'?`Opened by OTP${row.openedDay?', '+row.openedDay:''}`:row.status==='taken'?'Taken again since':'Not blocked';

export default function RejectedCandidates({grant,notice}:{grant:string;notice?:(message:string)=>void}){
 const[rows,setRows]=useState<Row[]>([]),[canMark,setCanMark]=useState(false),[loading,setLoading]=useState(true),[error,setError]=useState(''),[chip,setChip]=useState<Status|''>(''),[asking,setAsking]=useState(''),[busy,setBusy]=useState(false);
 async function load(){setLoading(true);setError('');try{const out=await api<{rows:Row[];canMark:boolean}>(grant,'candidate-block');setRows(out.rows);setCanMark(out.canMark);}catch(cause){setError((cause as Error).message);}finally{setLoading(false);}}
 useEffect(()=>{void load();
 // eslint-disable-next-line react-hooks/exhaustive-deps
 },[grant]);
 const shown=rows.filter(row=>!chip||row.status===chip);
 const{sorted,sort,onSort}=useTableSort(shown,(row:Row,key:string)=>key==='status'?statusText(row):key==='step'?`${row.step} ${row.by}`:row[key as keyof Row]);
 async function mark(row:Row){
  setBusy(true);setError('');
  try{const out=await api<{untilText:string}>(grant,'candidate-block','POST',{action:'mark',id:row.id});setAsking('');notice?.(`${row.name}: marked "Candidate rejected". Taken again only with the Directors' OTP (3 months end on ${out.untilText}).`);await load();}
  catch(cause){setError((cause as Error).message);}finally{setBusy(false);}
 }
 return <section className="data-card">
  <div className="data-heading">
   <div><h2>Rejected candidates</h2><p>A rejected or failed candidate is taken again, at any site, only with an OTP: the Directors' inside the 3 months, the Regional HR's after them. The OTP is asked under the Aadhaar number of the trial or joining form.</p></div>
   <button onClick={()=>void load()} disabled={loading}><RefreshCw/>Refresh</button>
  </div>
  {error&&<p className="employee-import-error" role="alert">The list could not be read: {error} Press Refresh.</p>}
  {!(error&&!rows.length)&&<div className="rc-chips" role="group" aria-label="Show">{CHIPS.map(([value,label])=>{const count=value?rows.filter(row=>row.status===value).length:rows.length;
   return (!value||count>0)&&<button key={value||'all'} type="button" aria-pressed={chip===value} onClick={()=>setChip(value)}>{label} {count}</button>;})}</div>}
  {loading?<p role="status">Reading the rejected candidates…</p>:error&&!rows.length?null:!rows.length?<p>No rejected candidate at your sites.</p>:
  <div className="table-scroll rc-scroll" role="region" aria-label="Rejected candidates" tabIndex={0}>
   <table data-smart-print-list="rejected-candidates">
    <thead><tr><th scope="col">Sr. No.</th>{COLUMNS.map(([label,key])=><SortableHeader key={key} scope="col" label={label} sortKey={key} sort={sort} onSort={onSort}/>)}{canMark&&<th scope="col" className="row-action-heading">Actions</th>}</tr></thead>
    <tbody>{sorted.map((row,index)=><tr key={row.key}>
     <td>{index+1}</td><td>{row.name}</td><td>{row.aadhaar||'—'}</td><td>{row.site||'—'}</td><td>{row.form}</td><td>{row.code||'—'}</td><td>{when(row.at)}</td>
     <td>{row.step}{row.by&&<div className="rc-note">{row.by}</div>}</td><td>{row.reason||'—'}</td><td>{row.times||'—'}</td><td>{row.untilText||'—'}</td>
     <td><span className={`rc-tag ${row.status}`}>{statusText(row)}</span>{row.note&&<div className="rc-note">{row.note}</div>}{row.usedForm&&<div className="rc-note">Form {row.usedForm}</div>}</td>
     {canMark&&<td className="rc-act">{row.status==='notblocked'&&row.id&&(asking===row.key
       ?<><button type="button" disabled={busy} onClick={()=>void mark(row)}>{busy?'Saving…':'Yes, block the candidate'}</button> <button type="button" disabled={busy} onClick={()=>setAsking('')}>No</button></>
       :<button type="button" onClick={()=>setAsking(row.key)}>Mark "Candidate rejected"</button>)}</td>}
    </tr>)}</tbody>
   </table>
  </div>}
 </section>;
}

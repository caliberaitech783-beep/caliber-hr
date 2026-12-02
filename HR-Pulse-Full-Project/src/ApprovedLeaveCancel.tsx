import {useState} from 'react';
import {Ban} from 'lucide-react';
import {api} from './api';
import ImportPreview from './smartPrint/ImportPreview';
import type {SpColumn} from './smartPrint/smartPrintModel';

/* Leave Request › Cancel approved leave (owner, 2 Dec 2026: "REMOVE ALL LEAVE ENTRIES", "Majri leaves too", "Yes, build
 * it"). Lists the APPROVED leave of the login's sites (server/leave-cancel.mjs) in the same filter-and-tick dialog as the
 * imports; the leaves shown and ticked are cancelled together with one reason. A cancelled leave is kept with who, when
 * and why; its days leave the roster, the Final Report, payroll and Pulse-II, except days already locked or paid. */

type Leave={id:string;version:number;code:string;employeeCode:string;employeeName:string;site:string;fromDate:string;toDate:string;days:number|string;reason:string;importedFrom:string};

const COLUMNS:SpColumn[]=[{key:'code',label:'Request'},{key:'employeeCode',label:'Employee ID'},{key:'employeeName',label:'Employee name'},{key:'site',label:'Site'},{key:'fromDate',label:'From date'},{key:'toDate',label:'To date'},{key:'days',label:'Days'},{key:'reason',label:'Reason'},{key:'importedFrom',label:'Imported from'}];
const WORDING={heading:'Cancel approved leave',verb:'Cancel',busy:'Cancelling…',
  note:'Nothing is cancelled yet. Filter the leaves and untick any you want to keep; only the leaves shown and ticked are cancelled. A cancelled leave is kept in the list as Cancelled; its days are no longer paid as leave in the roster, Final Report, payroll and Pulse-II, except days already locked in the Final Report or on a finalized payslip.'};

export default function ApprovedLeaveCancel({grant,notice,done}:{grant:string;notice:(s:string)=>void;done:()=>Promise<void>|void}){
  const[leaves,setLeaves]=useState<Leave[]|null>(null),[more,setMore]=useState(false),[reason,setReason]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const close=()=>{setLeaves(null);setReason('');};

  async function open(){
    setBusy(true);setError('');
    try{
      const listed=await api<{leaves:Leave[];more:boolean}>(grant,'leave-cancel','POST',{list:true},60000);
      if(!listed.leaves.length){notice('There is no approved leave at your sites to cancel.');return;}
      setLeaves(listed.leaves);setMore(listed.more);
    }catch(problem){setError((problem as Error).message);}
    finally{setBusy(false);}
  }

  async function cancel(indexes:number[]){
    if(!leaves)return;
    if(reason.trim().length<5)throw new Error('Write why the leave is cancelled (5 letters at least).');
    const chosen=indexes.map(index=>leaves[index]);
    const result=await api<{cancelled:number}>(grant,'leave-cancel','POST',{apply:true,reason:reason.trim(),leaves:chosen.map(leave=>({id:leave.id,version:leave.version}))},120000);
    close();
    notice(`${result.cancelled} approved leave${result.cancelled===1?'':'s'} cancelled`);
    await done();
  }

  return <>
    <button type="button" disabled={busy} onClick={()=>void open()}><Ban/>{busy?'Reading…':'Cancel approved leave'}</button>
    {error&&<p className="error" role="alert">{error}</p>}
    {leaves&&<ImportPreview title="Approved leave" fileName={`${leaves.length} approved leave${leaves.length===1?'':'s'} at your sites`} columns={COLUMNS}
      unit={['leave','leaves']} wording={WORDING}
      notes={more?[`Only the first ${leaves.length.toLocaleString('en-IN')} approved leaves are listed; cancel these, then open the list again.`]:[]}
      rows={leaves.map(leave=>Object.fromEntries(COLUMNS.map(column=>[column.key,String(leave[column.key as keyof Leave]??'')])))}
      footer={<label className="stp-reason">Reason <input aria-label="Reason for cancelling" value={reason} maxLength={300} placeholder="Why these leaves are cancelled" onChange={event=>setReason(event.target.value)}/></label>}
      onImport={cancel} onClose={close}/>}
  </>;
}

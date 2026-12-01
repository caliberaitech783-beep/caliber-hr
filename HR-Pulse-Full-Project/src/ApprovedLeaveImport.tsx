import {useState} from 'react';
import {Download} from 'lucide-react';
import {api} from './api';
import {downloadExcel,excelAccept} from './excelFiles';
import ImportPreview,{type ImportProblem} from './smartPrint/ImportPreview';
import type {SpColumn} from './smartPrint/smartPrintModel';
import {LEAVE_TEMPLATE_HEADINGS,readLeaveSheet,type LeaveSheetLine} from './leaveExcel';

/* Leave requests › Import approved leave (owner, 1 Dec 2026: Majri OB's Nov-26 leave sheet, "this are paid leave"). The
 * server places every line (server/approved-leave-import.mjs): Employee ID in Employee Master or the joined employees of
 * the login's sites, dates, a leave already there. The lines it can place open in the import-with-filter preview; the
 * ticked ones are saved APPROVED, every day paid as a working day, and reach the roster, the Final Report and salary. */

type Placed={line:number;ok:boolean;reason?:string;employeeCode:string;employeeName:string;site:string;department?:string;designation?:string;fromDate?:string;toDate?:string;days?:number};
type Applied={imported:number;codes:string[];held:{line:number;reason:string}[]};

const COLUMNS:SpColumn[]=[{key:'line',label:'Line'},{key:'employeeCode',label:'Employee ID'},{key:'employeeName',label:'Employee name'},{key:'site',label:'Site'},{key:'department',label:'Department'},{key:'designation',label:'Designation'},{key:'fromDate',label:'From date'},{key:'toDate',label:'To date'},{key:'days',label:'Days'},{key:'reason',label:'Reason'}];

export default function ApprovedLeaveImport({grant,notice,done}:{grant:string;notice:(s:string)=>void;done:()=>Promise<void>|void}){
  const[file,setFile]=useState(''),[lines,setLines]=useState<LeaveSheetLine[]>([]),[placed,setPlaced]=useState<Placed[]>([]),[busy,setBusy]=useState(false),[error,setError]=useState(''),[result,setResult]=useState<Applied|null>(null);
  const ok=placed.filter(item=>item.ok);
  const problems:ImportProblem[]=placed.filter(item=>!item.ok).map(item=>({where:'Line '+item.line,name:[item.employeeCode,item.employeeName].filter(Boolean).join(' · '),site:item.site,message:item.reason||''}));
  const close=()=>{setPlaced([]);setLines([]);setFile('');};

  async function choose(chosen:File){
    setBusy(true);setError('');setResult(null);close();
    try{
      const read=await readLeaveSheet(chosen);
      const checked=await api<{lines:Placed[]}>(grant,'leave-import','POST',{lines:read},60000);
      setLines(read);setPlaced(checked.lines);setFile(chosen.name);
      if(!checked.lines.some(item=>item.ok))setError(`None of the ${read.length} lines can be imported: ${checked.lines[0]?.reason||''}${checked.lines.length>1?' (and others)':''}`);
    }catch(problem){setError((problem as Error).message);}
    finally{setBusy(false);}
  }

  async function save(indexes:number[]){
    const wanted=new Set(indexes.map(index=>ok[index].line));
    const applied=await api<Applied>(grant,'leave-import','POST',{apply:true,fileName:file,lines:lines.filter(line=>wanted.has(line.line))},300000);
    if(applied.held.length){setResult(applied);throw new Error(`Nothing was saved: ${applied.held.length} line${applied.held.length===1?'':'s'} can no longer be imported (line ${applied.held[0].line}: ${applied.held[0].reason}). Choose the file again.`);}
    const left=ok.length-indexes.length;
    close();setResult(applied);
    notice(`${applied.imported} approved leave${applied.imported===1?'':'s'} imported, paid as working days${left?`; ${left} left out by the filters`:''}`);
    await done();
  }

  return <div className="import-box"><h3>Import approved leave</h3>
    <p>For a site's approved leave sheet: one line per leave with Employee ID (CMPL, CMLL or the number alone), Leave From Date and To Date; Approved Leave (days) is checked against the dates; Site when the ID is at two sites. Name, company, department, designation and site are taken from Employee Master. Each line is saved as <strong>approved leave, every day paid as a working day</strong> (no approval route, no leave balance used), and shows in the Final Attendance Roster, the Final Report and salary. A day already locked in the Final Report keeps what was locked. Up to 500 lines.</p>
    <button type="button" onClick={()=>void downloadExcel('approved-leave-template.xlsx',LEAVE_TEMPLATE_HEADINGS,[])}><Download/>Download template</button>
    <label className="file-label">{busy?'Checking…':'Choose Excel'}<input type="file" aria-label="Choose approved leave Excel" accept={excelAccept} disabled={busy} onChange={event=>{const chosen=event.target.files?.[0];event.target.value='';if(chosen)void choose(chosen);}}/></label>
    {error&&<p className="error" role="alert">{error}</p>}
    {result&&result.held.length>0&&<div role="status"><ul>{result.held.map(item=><li key={item.line}>Line {item.line}: {item.reason}</li>)}</ul></div>}
    {ok.length>0&&<ImportPreview title="Approved leave" fileName={file} columns={COLUMNS} problems={problems} unit={['leave','leaves']}
      notes={[`${ok.length} of ${placed.length} lines can be imported; each is saved approved and paid as working days.`]}
      rows={ok.map(item=>Object.fromEntries(COLUMNS.map(column=>[column.key,String(item[column.key as keyof Placed]??'')])))}
      onImport={save} onClose={close}/>}
  </div>;
}

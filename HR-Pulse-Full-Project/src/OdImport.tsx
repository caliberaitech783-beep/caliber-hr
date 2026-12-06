import {useState} from 'react';
import {Download} from 'lucide-react';
import {api} from './api';
import {downloadExcel,excelAccept} from './excelFiles';
import ImportPreview,{type ImportProblem} from './smartPrint/ImportPreview';
import type {SpColumn} from './smartPrint/smartPrintModel';
import {OD_TEMPLATE_HEADINGS,readOdSheet,type OdSheetLine} from './odExcel';

/* OD requests › Import Excel (owner, 1 Dec 2026). The server places every line (server/od-import.mjs): Employee ID in
 * Employee Master or the joined employees of the login's sites, dates, an OD already there, the approval route. The
 * lines it can place open in the import-with-filter preview; the ticked ones are saved and submitted into the OD route. */

type Placed={line:number;ok:boolean;reason?:string;employeeCode:string;employeeName:string;site:string;department?:string;designation?:string;dutyType?:string;fromDate?:string;toDate?:string;visitLocation?:string;purpose?:string;authorityName?:string;reportingTo?:string;route?:string};
type Applied={submitted:number;codes:string[];drafts:{line:number;code:string;reason:string}[];held:{line:number;reason:string}[]};

const COLUMNS:SpColumn[]=[{key:'line',label:'Line'},{key:'employeeCode',label:'Employee ID'},{key:'employeeName',label:'Employee name'},{key:'site',label:'Site'},{key:'department',label:'Department'},{key:'designation',label:'Designation'},{key:'dutyType',label:'Duty type'},{key:'fromDate',label:'From date'},{key:'toDate',label:'To date'},{key:'visitLocation',label:'Place to visit'},{key:'purpose',label:'Purpose'},{key:'authorityName',label:'Authority name'},{key:'reportingTo',label:'Reporting to'},{key:'route',label:'Approval route'}];

export default function OdImport({grant,notice,done,siteId,siteName}:{grant:string;notice:(s:string)=>void;done:()=>Promise<void>|void;siteId:string;siteName:string}){
  const[file,setFile]=useState(''),[lines,setLines]=useState<OdSheetLine[]>([]),[placed,setPlaced]=useState<Placed[]>([]),[busy,setBusy]=useState(false),[error,setError]=useState(''),[result,setResult]=useState<Applied|null>(null);
  const ok=placed.filter(item=>item.ok);
  const problems:ImportProblem[]=placed.filter(item=>!item.ok).map(item=>({where:'Line '+item.line,name:[item.employeeCode,item.employeeName].filter(Boolean).join(' · '),site:item.site,message:item.reason||''}));
  const close=()=>{setPlaced([]);setLines([]);setFile('');};

  async function choose(chosen:File){
    setBusy(true);setError('');setResult(null);close();
    try{
      const read=await readOdSheet(chosen);
      const checked=await api<{lines:Placed[]}>(grant,'od-import','POST',{siteId,lines:read},60000);
      setLines(read);setPlaced(checked.lines);setFile(chosen.name);
      if(!checked.lines.some(item=>item.ok))setError(`None of the ${read.length} lines can be imported: ${checked.lines[0]?.reason||''}${checked.lines.length>1?' (and others)':''}`);
    }catch(problem){setError((problem as Error).message);}
    finally{setBusy(false);}
  }

  async function save(indexes:number[]){
    const wanted=new Set(indexes.map(index=>ok[index].line));
    const applied=await api<Applied>(grant,'od-import','POST',{apply:true,siteId,lines:lines.filter(line=>wanted.has(line.line))},300000);
    const left=ok.length-indexes.length;
    close();setResult(applied);
    notice(`${applied.submitted} OD request${applied.submitted===1?'':'s'} submitted for approval${applied.drafts.length?`; ${applied.drafts.length} kept as drafts`:''}${applied.held.length?`; ${applied.held.length} not imported`:''}${left?`; ${left} left out by the filters`:''}`);
    await done();
  }

  return <div className="import-box"><h3>Bulk import OD requests · {siteName}</h3>
    <p>Upload up to 500 OD requests for <b>{siteName}</b>. Employee ID, From date, To date, Place to visit and Purpose are required; Duty type is On duty (blank) or VTC with its centre / course. Employee and site details are verified against Employee Master. Invalid or different-site lines stay in the preview and are not saved. Valid lines enter the normal HOD → Regional HR approval route.</p>
    <button type="button" onClick={()=>void downloadExcel('od-requests-template.xlsx',OD_TEMPLATE_HEADINGS,[])}><Download/>Download template</button>
    <label className="file-label">{busy?'Checking…':'Choose Excel'}<input type="file" aria-label="Choose OD Excel" accept={excelAccept} disabled={busy} onChange={event=>{const chosen=event.target.files?.[0];event.target.value='';if(chosen)void choose(chosen);}}/></label>
    {error&&<p className="error" role="alert">{error}</p>}
    {result&&(result.drafts.length>0||result.held.length>0)&&<div role="status"><p>{result.submitted} submitted{result.codes.length?` (${result.codes.slice(0,10).join(', ')}${result.codes.length>10?'…':''})`:''}.</p><ul>
      {result.drafts.map(item=><li key={'d'+item.line}>Line {item.line}: {item.code} kept as a draft, not submitted: {item.reason}</li>)}
      {result.held.map(item=><li key={'h'+item.line}>Line {item.line}: not imported: {item.reason}</li>)}
    </ul></div>}
    {ok.length>0&&<ImportPreview title="OD requests" fileName={file} columns={COLUMNS} problems={problems} unit={['OD request','OD requests']}
      notes={[`${ok.length} of ${placed.length} lines can be imported; each is submitted for approval.`]}
      rows={ok.map(item=>Object.fromEntries(COLUMNS.map(column=>[column.key,String(item[column.key as keyof Placed]??'')])))}
      onImport={save} onClose={close}/>}
  </div>;
}

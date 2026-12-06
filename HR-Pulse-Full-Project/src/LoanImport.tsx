import {useState} from 'react';
import {Download} from 'lucide-react';
import {api} from './api';
import {downloadExcel} from './excelFiles';
import ImportPreview,{type ImportProblem} from './smartPrint/ImportPreview';
import type {SpColumn} from './smartPrint/smartPrintModel';
import {LOAN_TEMPLATE_HEADINGS,monthText,readLoanSheet,type LoanSheetLine} from './loanExcel';

/* Loan and Advances › Import from Excel (owner, 1 Dec 2026: "add import from excel for old loan entries"). The server
 * places every line (server/loans-import.mjs); the lines it can place open in the import-with-filter preview and only the
 * ticked ones are saved, each with what was already recovered as opening recoveries. */

type Placed={line:number;ok:boolean;reason?:string;employeeCode:string;employeeName:string;site?:string;type?:string;purpose?:string;issueDate?:string;amount?:number;
 emi?:number;instalments?:number;startMonth?:string;recovered?:number;pending?:number;nextMonth?:string;nextAmount?:number;endMonth?:string;note?:string;action?:string;change?:string};

const COLUMNS:SpColumn[]=[{key:'line',label:'Line'},{key:'action',label:'Action'},{key:'employeeCode',label:'Employee ID'},{key:'employeeName',label:'Name'},{key:'site',label:'Site'},{key:'type',label:'Type'},
 {key:'purpose',label:'Purpose'},{key:'issueDate',label:'Issue date'},{key:'amount',label:'Amount'},{key:'emi',label:'EMI / first part'},{key:'instalments',label:'Instalments'},
 {key:'startMonth',label:'First deduction'},{key:'recovered',label:'Already recovered'},{key:'pending',label:'Pending'},{key:'nextMonth',label:'Next salary month'},
 {key:'nextAmount',label:'Next deduction'},{key:'endMonth',label:'Ends'},{key:'change',label:'Change to saved loan'},{key:'note',label:'Note'}];

export default function LoanImport({grant,notice,done}:{grant:string;notice:(s:string)=>void;done:()=>Promise<void>|void}){
 const[file,setFile]=useState(''),[lines,setLines]=useState<LoanSheetLine[]>([]),[placed,setPlaced]=useState<Placed[]>([]),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const ok=placed.filter(item=>item.ok);
 const problems:ImportProblem[]=placed.filter(item=>!item.ok).map(item=>({where:'Line '+item.line,name:[item.employeeCode,item.employeeName].filter(Boolean).join(' · '),site:item.site,message:item.reason||''}));
 const close=()=>{setPlaced([]);setLines([]);setFile('');};

 async function choose(chosen:File){
  setBusy(true);setError('');close();
  try{
   const read=await readLoanSheet(chosen);
   const checked=await api<{lines:Placed[]}>(grant,'loans/import','POST',{lines:read},60000);
   setLines(read);setPlaced(checked.lines);setFile(chosen.name);
   if(!checked.lines.some(item=>item.ok))setError(`None of the ${read.length} lines can be imported: line ${checked.lines[0]?.line}: ${checked.lines[0]?.reason||''}${checked.lines.length>1?' (and others)':''}`);
  }catch(problem){setError((problem as Error).message);}
  finally{setBusy(false);}
 }

 async function save(indexes:number[]){
  const wanted=new Set(indexes.map(index=>ok[index].line));
  const applied=await api<{imported:number;overwritten?:number;unchanged?:number;amount:number;recovered:number}>(grant,'loans/import','POST',{apply:true,file,lines:lines.filter(line=>wanted.has(line.line))},300000);
  const left=ok.length-indexes.length;
  close();
  notice(`${applied.imported} new loan / advance line${applied.imported===1?'':'s'} imported, ${applied.overwritten||0} saved line${applied.overwritten===1?'':'s'} overwritten from the sheet${applied.unchanged?`, ${applied.unchanged} already the same`:''}: ₹${applied.amount.toLocaleString('en-IN')} sanctioned, ₹${applied.recovered.toLocaleString('en-IN')} already recovered${left?`; ${left} left out by the filters`:''}${problems.length?`; ${problems.length} could not be imported`:''}.`);
  await done();
 }

 return <div className="import-box"><h3>Import old loans from Excel</h3>
  <p>The loan report (Emp ID, Loan Sanction Date, Loan Type Name, Loan Sanction Amount, No Of Installment, AMOUNT PER MONTH and one column per month) is read as it is: each month's deduction before this month is saved as recovered, and payroll takes the next instalment from the first month not yet deducted. The template (Employee ID, Type, Issue date, Amount, instalments or EMI, First deduction month, Already recovered) and the old tracker's Copy as CSV work too. Only lines with a balance are added as new loans; fully recovered lines (unless they close a saved loan) and lines recovered beyond the amount are listed and left out. Name, site and designation come from Employee Master. A loan already saved for the same person, type and issue date is never added twice: it is overwritten from the sheet (amount, dates, EMI and the months recovered before this month); what payroll or Pulse-II's salary already recovered stays, and a cleared line closes it. Up to 500 lines.</p>
  <button type="button" onClick={()=>void downloadExcel('loan-and-advances-template.xlsx',LOAN_TEMPLATE_HEADINGS,[])}><Download/>Download template</button>
  <label className="file-label">{busy?'Checking…':'Choose Excel'}<input type="file" aria-label="Choose loan Excel" accept=".xlsx,.xls,.csv" disabled={busy} onChange={event=>{const chosen=event.target.files?.[0];event.target.value='';if(chosen)void choose(chosen);}}/></label>
  {error&&<p className="error" role="alert">{error}</p>}
  {ok.length>0&&<ImportPreview title="Loan and Advances" fileName={file} columns={COLUMNS} problems={problems} unit={['loan line','loan lines']}
   notes={[`${ok.length} of ${placed.length} lines can be imported: ${ok.filter(item=>item.action==='New').length} new, ${ok.filter(item=>item.action==='Overwrite').length} overwrite a saved loan, ${ok.filter(item=>item.action==='Unchanged').length} already the same. Already recovered is saved as opening recoveries; payroll deducts the rest.`]}
   rows={ok.map(item=>Object.fromEntries(COLUMNS.map(column=>[column.key,column.key==='nextMonth'||column.key==='startMonth'||column.key==='endMonth'?monthText(String(item[column.key as keyof Placed]??'')):String(item[column.key as keyof Placed]??'')])))}
   onImport={save} onClose={close}/>}
 </div>;
}

import {downloadWorkbook} from './excelFiles';
import {isApproved,isSplit,monthText,scheduleShown,type Loan,type Row} from './LoanAdvances';
import type {SpColumn,SpRow} from './smartPrint/smartPrintModel';
import {timeTaken} from './timeTaken';

/* Loan and Advances › download with full details (owner, 15 Dec 2026, on the Register: "need the download option with full
   details"). Every line of the Register as filtered, with the person, the loan, where it stands, who raised and approved it
   (Office HR → RHR → Director: by, date and time in India time, time taken), EMI changes, foreclosure, recoveries, who
   entered or cancelled it. The workbook adds a sheet for each loan's month by month, its recoveries, EMI changes and the
   whole approval trail. */

export const LOAN_EXPORT_COLUMNS:SpColumn[]=[
 ['employeeId','Employee ID'],['name','Name'],['department','Department'],['designation','Designation'],['employeeStatus','Employee status'],
 ['site','Site (now)'],['givenAt','Given at site'],['type','Type'],['purpose','Purpose'],['sanctionDate','Sanction date'],['issueDate','Issue date'],
 ['amount','Amount'],['plan','Recovery plan'],['instalments','Instalments'],['emi','EMI (sanctioned)'],['emiNow','EMI now'],['startMonth','First deduction'],
 ['recovered','Recovered'],['monthsRecovered','Months recovered'],['sheet','In salary sheet'],['pending','Pending'],['nextMonth','Next due month'],['next','Next due'],
 ['ends','Ends'],['status','Status'],['missed','Months not recovered'],
 ['approval','Approval'],['waitingWith','Waiting with'],['raisedBy','Raised by'],['raisedAt','Raised on'],
 ['officeHrBy','Office HR approved by'],['officeHrAt','Office HR approved on'],['officeHrTook','Office HR time taken'],
 ['rhrBy','RHR approved by'],['rhrAt','RHR approved on'],['rhrTook','RHR time taken'],
 ['directorBy','Director approved by'],['directorAt','Director approved on'],['directorTook','Director time taken'],
 ['totalTook','Total time taken'],['waitingFor','Waiting for'],['rejectedBy','Rejected by'],['rejectedAt','Rejected on'],['rejectReason','Reject reason'],
 ['emiChanges','EMI changes'],['foreclosure','Foreclosure'],['recoveries','Recoveries'],
 ['addedBy','Entered by'],['addedAt','Entered on'],['cancelledBy','Cancelled by'],['cancelledAt','Cancelled on'],['cancelReason','Cancel reason'],['remarks','Remarks'],
].map(([key,label])=>({key,label}));
const MONEY=new Set(['amount','emi','emiNow','recovered','sheet','pending','next']);

const round=(n:number)=>Math.round((n+Number.EPSILON)*100)/100;
const dmy=(value:string)=>/^\d{4}-\d{2}-\d{2}/.test(value||'')?`${value.slice(8,10)}-${value.slice(5,7)}-${value.slice(0,4)}`:'';
/** dd-mm-yyyy HH:MM in India time. */
export const stamp=(at:string|null|undefined)=>{const t=Date.parse(at||'');return Number.isFinite(t)?new Date(t).toLocaleString('en-GB',{timeZone:'Asia/Kolkata',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',hour12:false}).replace(/\//g,'-').replace(',',''):'';};
const money=(n:number)=>Number(n||0).toLocaleString('en-IN',{maximumFractionDigits:2});
const STEPS:[string,string][]=[['OFFICE_HR','Office HR'],['RHR','RHR'],['DIRECTOR','Director']];
const WAITING:Record<string,string>={OFFICE_HR:'Office HR',RHR:'RHR',DIRECTOR:'Director'};

/** Who raised it and who decided each step, since it was last sent (an edit sends it again from the start). */
export function approvalOf(loan:Loan,now=Date.now()){
 const out:Record<string,string>={};
 if(!loan.approval&&isApproved(loan)){out.approval='Approved (saved before the approval route)';return out;}
 const trail=loan.approval?.trail||[];
 const start=Math.max(0,trail.map(t=>t.action.startsWith('Raised')||t.action==='Edited and sent again').lastIndexOf(true));
 const since=trail.slice(start),raised=since[0];
 out.approval=loan.cancelledAt?'Cancelled':isApproved(loan)?'Approved':loan.approvalStatus==='REJECTED'?'Rejected':`Waiting for ${WAITING[loan.approvalStatus||'']||'approval'}`;
 if(raised){out.raisedBy=raised.by;out.raisedAt=stamp(raised.at);}
 let before=raised?.at||'',last='';
 for(const [step,name] of STEPS){
  const key=step==='OFFICE_HR'?'officeHr':step==='RHR'?'rhr':'director';
  let done=since.filter(t=>t.step===step&&t.action==='Approved').slice(-1)[0];
  // Raised by one of the site's Office HR: that is the Office HR step.
  if(!done&&step==='OFFICE_HR'&&raised?.action==='Raised by Office HR')done=raised;
  if(!done)continue;
  out[key+'By']=done.by+(done===raised?' (raised it)':'');out[key+'At']=stamp(done.at);
  out[key+'Took']=done===raised?'':timeTaken(before,done.at);before=done.at;last=done.at;
 }
 const rejected=since.filter(t=>t.action==='Rejected').slice(-1)[0];
 if(rejected){out.rejectedBy=`${rejected.by} (${WAITING[rejected.step]||rejected.step})`;out.rejectedAt=stamp(rejected.at);out.rejectReason=rejected.remark||'';last=rejected.at;}
 if(raised&&(isApproved(loan)||rejected)&&last)out.totalTook=timeTaken(raised.at,last);
 if(!loan.cancelledAt&&['OFFICE_HR','RHR','DIRECTOR'].includes(loan.approvalStatus||'')){
  const route=loan.approval?.route,list=loan.approvalStatus==='OFFICE_HR'?route?.officeHr:loan.approvalStatus==='RHR'?route?.rhr:route?.directors;
  out.waitingWith=(list||[]).join(', ')||'nobody set';
  out.waitingFor=timeTaken(before||loan.addedAt,now);
 }
 return out;
}

const planText=(r:Row)=>isSplit(r)?(r.firstPart<r.amount?`2 months: ${monthText(r.startMonth)} ${money(r.firstPart)}, then ${money(round(r.amount-r.firstPart))}`:`Whole in ${monthText(r.startMonth)}`)
 :`${r.instalments} instalments of ${money(r.emi)} from ${monthText(r.startMonth)}`;

/** One line of the full details, with money as numbers (the workbook) or text (Print/Export). */
export function loanDetail(r:Row,now=Date.now()):Record<string,string|number>{
 const live=(r.recoveries||[]).filter(x=>!x.removedAt);
 return {employeeId:r.employeeId,name:r.name,department:r.department||'',designation:r.designation||'',employeeStatus:r.employeeStatus||'',
  site:r.d.site,givenAt:r.site,type:r.type,purpose:r.purpose||'',sanctionDate:dmy(r.sanctionDate),issueDate:dmy(r.issueDate),
  amount:r.amount,plan:planText(r),instalments:r.instalments,emi:r.emi,emiNow:r.d.emiNow,startMonth:monthText(r.startMonth),
  recovered:r.d.recovered,monthsRecovered:r.schedule.lines.filter(l=>l.status==='Recovered').length,sheet:r.d.sheet,pending:r.d.pending,
  nextMonth:r.d.next?monthText(r.d.next.month):'',next:r.d.next?.amount??'',ends:r.cancelledAt?'':monthText(r.d.end),status:r.d.status,missed:r.d.missed||'',
  ...approvalOf(r,now),
  emiChanges:(r.plan||[]).slice(1).map(p=>`${money(p.emi)} from ${monthText(p.from)} (${p.reason}, ${p.by}, ${stamp(p.at)})`).join('; '),
  foreclosure:r.foreclosure?`${money(r.foreclosure.amount)} in ${monthText(r.foreclosure.month)} by ${r.foreclosure.mode.toLowerCase()}${r.foreclosure.ref?` (${r.foreclosure.ref})`:''}, ${r.foreclosure.by}, ${stamp(r.foreclosure.at)}`:'',
  recoveries:live.sort((a,b)=>a.month.localeCompare(b.month)).map(x=>`${monthText(x.month)} ${money(x.amount)} ${x.source}${x.ref?' '+x.ref:''}`).join('; '),
  addedBy:r.addedBy,addedAt:stamp(r.addedAt),cancelledBy:r.cancelledBy||'',cancelledAt:stamp(r.cancelledAt),cancelReason:r.cancelReason||'',remarks:r.remarks||''};
}

/** The lines for Print/Export (Smart Print reads text). */
export function loanExportLines(rows:Row[],now=Date.now()):SpRow[]{
 return rows.map(r=>{const d=loanDetail(r,now);return Object.fromEntries(LOAN_EXPORT_COLUMNS.map(c=>{const v=d[c.key]??'';return [c.key,MONEY.has(c.key)&&typeof v==='number'?money(v):String(v)];}));});
}

/** The workbook: Register with full details, then Month by month, Recoveries, EMI changes and Approvals of the same lines. */
export type LoanSheet={name:string;columns:string[];rows:Record<string,string|number>[]};
export function loanWorkbookSheets(rows:Row[],salaryMonth:string,now=Date.now()):LoanSheet[]{
 const who=(r:Row)=>({'Employee ID':r.employeeId,Name:r.name,Site:r.d.site,Type:r.type,'Issue date':dmy(r.issueDate),'Loan amount':r.amount});
 const head=['Employee ID','Name','Site','Type','Issue date','Loan amount'];
 const register=rows.map(r=>{const d=loanDetail(r,now);return Object.fromEntries(LOAN_EXPORT_COLUMNS.map(c=>[c.label,d[c.key]??'']));});
 const months=rows.filter(r=>!r.cancelledAt).flatMap(r=>scheduleShown(r,salaryMonth).map((l,i)=>({...who(r),'#':i+1,Month:monthText(l.month),Amount:l.amount,'Balance after':l.balance,Status:l.shown,By:l.by})));
 const recoveries=rows.flatMap(r=>[...(r.recoveries||[])].sort((a,b)=>a.month.localeCompare(b.month)||String(a.addedAt).localeCompare(String(b.addedAt))).map(x=>({...who(r),
  'For month':monthText(x.month),Amount:x.amount,'Recovered by':x.source,'Receipt / ref':x.ref,Note:x.note,'Recorded by':x.addedBy,'Recorded on':stamp(x.addedAt),
  Removed:x.removedAt?'Yes':'','Removed by':x.removedBy||'','Removed on':stamp(x.removedAt),'Remove reason':x.removeReason||''})));
 const plans=rows.flatMap(r=>(r.plan||[]).map((p,i)=>({...who(r),What:i===0?'Sanctioned':p.reason.startsWith('Edited')?'Edited':'EMI changed','From month':monthText(p.from),EMI:p.emi,Reason:p.reason,By:p.by,On:stamp(p.at)})));
 const approvals=rows.flatMap(r=>{const trail=r.approval?.trail||[];let before='';
  return trail.map(t=>{const took=t.action.startsWith('Raised')||t.action==='Edited and sent again'?'':timeTaken(before,t.at);before=t.at;
   return {...who(r),Step:WAITING[t.step]||t.step,Action:t.action,By:t.by,'Date and time':stamp(t.at),'Time taken':took,Remark:t.remark||''};});});
 return [
  {name:'Register (full details)',columns:LOAN_EXPORT_COLUMNS.map(c=>c.label),rows:register},
  {name:'Month by month',columns:[...head,'#','Month','Amount','Balance after','Status','By'],rows:months},
  {name:'Recoveries',columns:[...head,'For month','Amount','Recovered by','Receipt / ref','Note','Recorded by','Recorded on','Removed','Removed by','Removed on','Remove reason'],rows:recoveries},
  {name:'EMI changes',columns:[...head,'What','From month','EMI','Reason','By','On'],rows:plans},
  {name:'Approvals',columns:[...head,'Step','Action','By','Date and time','Time taken','Remark'],rows:approvals},
 ];
}

/** A tab's own lines (Month view, Site summary, Day book) as the first sheet of the full-details workbook. */
export type TabSheet=LoanSheet&{file:string};

/** Full details of the loans of a tab: the tab's own sheet first (when given), then the Register's five sheets for the
   loans behind its lines (owner, 15 Dec 2026: "add the same download to the other loan tabs"). */
export async function downloadLoanWorkbook(rows:Row[],salaryMonth:string,today:string,lead?:TabSheet){
 if(!rows.length)throw new Error('No line to download: change the filters.');
 const sheets:LoanSheet[]=loanWorkbookSheets(rows,salaryMonth);
 await downloadWorkbook(`Loan-and-Advances-Full-details-${lead?lead.file+'-':''}${today}.xlsx`,lead?[{name:lead.name,columns:lead.columns,rows:lead.rows},...sheets]:sheets);
}

/** A tab's sheet as Print/Export lines: the sheet's headings are the columns, amounts written as on the Register's. */
export function sheetLines(sheet:LoanSheet):{columns:SpColumn[];rows:SpRow[]}{
 return {columns:sheet.columns.map(c=>({key:c,label:c})),
  rows:sheet.rows.map(r=>Object.fromEntries(sheet.columns.map(c=>{const v=r[c]??'';return [c,typeof v==='number'?money(v):String(v)];})))};
}

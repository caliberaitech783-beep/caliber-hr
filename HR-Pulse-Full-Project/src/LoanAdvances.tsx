import {useEffect,useMemo,useState,type FormEvent,type ReactNode} from 'react';
import {matchesSmartSearch} from '../server/smart-search.mjs';
import {Download,FileSpreadsheet,Landmark,Plus,RefreshCw,Search,Upload,X} from 'lucide-react';
import {api} from './api';
import {downloadExcel} from './excelFiles';
import LoanImport from './LoanImport';
import {LOAN_EXPORT_COLUMNS,downloadLoanWorkbook,loanExportLines,sheetLines,type TabSheet} from './loanExport';
import SmartPrintToolbar from './smartPrint/SmartPrintToolbar';
import {listKey} from './smartPrint/smartPrintModel';
import {monthText} from './loanExcel';
import './loan-advances.css';

/* Payroll Management › Loan and Advances. Rebuilt (owner, 15 Dec 2026: "rebuild this loan and advances tab and make it
   workable properly with date wise month wise site wise"; preview docs/Loan-Advances-Preview.html approved: "good make
   it live"). Four tabs on the same loans: Register (every line, issue-date range), Month view (opening, given, due,
   recovered, in the salary sheet, short, closing), Site summary and Day book (date-wise). A loan counts under the
   person's current site in Employee Master (server/loans.mjs currentSites); the card shows where it was given.
   No Start button: the first deduction month decides (deductions never waited for Start).
   "In salary sheet" is the due of the salary month in progress (last month) not yet recorded: Pulse-II puts the full
   due in its sheet and records it when the Director approves; HR Pulse payroll records it at finalize. */

type Line={month:string;amount:number;status:'Recovered'|'Not recovered'|'Due'|'Foreclosure';balance:number;sources?:string[]};
type Schedule={lines:Line[];recovered:number;pending:number;next:Line|null;status:string;endMonth:string;recoveredCount:number;remainingCount:number;emiNow:number};
type Recovery={id:string;month:string;amount:number;source:string;ref:string;note:string;addedBy:string;addedAt:string;removedBy:string;removedAt:string|null;removeReason:string};
type Plan={startedAt?:string;from:string;emi:number;reason:string;by:string;at:string};
type Foreclosure={month:string;mode:string;ref:string;amount:number;by:string;at:string;recoveryId?:string};
export type Loan={id:string;employeeId:string;name:string;site:string;currentSite?:string;employeeStatus?:string;inSalarySheet?:number;department:string;designation:string;type:string;purpose:string;
 sanctionDate:string;issueDate:string;amount:number;startMonth:string;instalments:number;emi:number;firstPart:number;plan:Plan[];foreclosure:Foreclosure|null;remarks:string;
 addedBy:string;addedAt:string;cancelledBy:string;cancelledAt:string|null;cancelReason:string;recoveries:Recovery[];schedule:Schedule;
 approvalStatus?:string;approval?:Approval|null;canDecide?:boolean};
/* Approval Master › Loan (owner, 15 Dec 2026): Office HR → RHR → Director. Nothing is deducted before the Director approves. */
type Approval={route:{officeHr:string[];rhr:string[];directors:string[]};raisedBy:string;trail:{step:string;action:string;by:string;at:string;remark?:string}[]};
type Person={employeeId:string;name:string;site:string;department:string;designation:string;status:string};
type Derived={site:string;moved:boolean;recovered:number;sheet:number;pending:number;status:string;missed:number;next:Line|null;emiNow:number;end:string};
export type Row=Loan&{d:Derived};

const TYPES=['Loan','Advance','Salary Advance'];
export const STATUSES=['Waiting for Office HR','Waiting for RHR','Waiting for Director','Rejected','Not started','Active','Closes on approval','Closed','Foreclosed','Cancelled'];
const WAITING:Record<string,string>={OFFICE_HR:'Waiting for Office HR',RHR:'Waiting for RHR',DIRECTOR:'Waiting for Director',REJECTED:'Rejected'};
const STEP_NAMES:Record<string,string>={OFFICE_HR:'Office HR',RHR:'RHR',DIRECTOR:'Director'};
/** Approved, or saved before loans had an approval. */
export const isApproved=(loan:{approvalStatus?:string})=>!loan.approvalStatus||loan.approvalStatus==='APPROVED';
export const isWaiting=(loan:{approvalStatus?:string;cancelledAt?:string|null})=>!loan.cancelledAt&&['OFFICE_HR','RHR','DIRECTOR'].includes(loan.approvalStatus||'');
const OPENING_SOURCE='Opening (import)';
export {monthText};
export const addMonth=(ym:string,k:number)=>{let[y,m]=ym.split('-').map(Number);m+=k;y+=Math.floor((m-1)/12);m=((m-1)%12+12)%12+1;return `${y}-${String(m).padStart(2,'0')}`;};
const dmy=(value:string)=>/^\d{4}-\d{2}-\d{2}/.test(value||'')?`${value.slice(8,10)}-${value.slice(5,7)}-${value.slice(0,4)}`:'—';
const when=(value:string|null)=>value?new Date(value).toLocaleString('en-IN',{timeZone:'Asia/Kolkata',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit'}):'';
/** The India day (YYYY-MM-DD) of a saved time. */
export const indiaDay=(value:string|null|undefined)=>{
 if(!value)return '';
 const time=new Date(value);
 return Number.isNaN(time.getTime())?'':new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(time);
};
const rupees=(value:number)=>'₹'+Number(value||0).toLocaleString('en-IN',{minimumFractionDigits:0,maximumFractionDigits:2});
const dash=(value:number)=>Math.abs(value||0)>=0.005?rupees(value):'—';
const round=(n:number)=>Math.round((n+Number.EPSILON)*100)/100;
const total=<T,>(items:T[],f:(item:T)=>number)=>round(items.reduce((s,item)=>s+(f(item)||0),0));
const liveRecs=(loan:Loan)=>(loan.recoveries||[]).filter(r=>!r.removedAt);
const blank={type:'Loan',purpose:'',sanctionDate:'',issueDate:'',amount:'',instalments:'',emi:'',startMonth:'',months:'1',firstPart:'',remarks:''};
type Draft=typeof blank;

/* ---------- the rules, as the server counts them (server/loans.mjs) ---------- */

/** A salary advance of 1 or 2 months (a part and the rest); others run at an EMI (server: splitAdvance). */
export const isSplit=(loan:{type:string;instalments:number})=>loan.type==='Salary Advance'&&Number(loan.instalments||0)<=2;
/** EMI in force in a month: the latest plan line from that month or before. */
export function emiAt(loan:Pick<Loan,'plan'|'startMonth'|'emi'>,month:string){
 let emi=0;
 const plan=(loan.plan?.length?loan.plan:[{from:loan.startMonth,emi:loan.emi}]).map((p,i)=>({...p,i})).sort((a,b)=>a.from.localeCompare(b.from)||a.i-b.i);
 for(const p of plan)if(p.from<=month)emi=Number(p.emi);
 return emi;
}
/** What a month should take from a balance (the month's EMI, part, rest or the foreclosure). */
function target(loan:Loan,month:string,balance:number){
 if(month<loan.startMonth&&!(loan.foreclosure&&month>=loan.foreclosure.month))return 0;
 if(loan.foreclosure&&month>=loan.foreclosure.month)return balance;
 if(isSplit(loan))return month===loan.startMonth?Math.min(Number(loan.firstPart),balance):balance;
 return Math.min(emiAt(loan,month),balance);
}
/** One loan as the screen shows it, with `salaryMonth` the salary month in progress (last month). */
export function derive(loan:Loan,salaryMonth:string):Derived{
 const live=liveRecs(loan),s=loan.schedule,cancelled=!!loan.cancelledAt;
 if(!cancelled&&!isApproved(loan)){
  const site=loan.currentSite||loan.site;
  return {site,moved:!!loan.currentSite&&loan.currentSite!==loan.site,recovered:0,sheet:0,pending:loan.amount,status:WAITING[loan.approvalStatus||'']||'Waiting for approval',missed:0,next:null,emiNow:0,end:s.endMonth};
 }
 // The server sends what Pulse-II's sheet of that month takes and has not yet recorded; the schedule's line is the fallback.
 const sheet=cancelled?0:loan.inSalarySheet??s.lines.find(l=>l.month===salaryMonth&&(l.status==='Due'||l.status==='Foreclosure'))?.amount??0;
 const pending=round(Math.max(0,s.pending-sheet));
 const next=cancelled?null:s.lines.find(l=>(l.status==='Due'||l.status==='Foreclosure')&&l.month>salaryMonth)??null;
 const status=cancelled?'Cancelled':s.pending<=0.005?(loan.foreclosure?'Foreclosed':'Closed'):pending<=0.005?'Closes on approval'
  :!live.length&&loan.startMonth>salaryMonth?'Not started':'Active';
 const emiNow=cancelled||pending<=0.005?0:isSplit(loan)?(next?.amount??0):emiAt(loan,next?.month??salaryMonth);
 const site=loan.currentSite||loan.site;
 return {site,moved:!!loan.currentSite&&loan.currentSite!==loan.site,recovered:s.recovered,sheet,pending,status,
  missed:cancelled?0:s.lines.filter(l=>l.status==='Not recovered'&&!(l.month===salaryMonth&&sheet>0)).length,next,emiNow,end:s.endMonth};
}
/** The card's month by month: the salary sheet's amount counts in the month in progress, the balance after each month. */
export function scheduleShown(row:Row,salaryMonth:string){
 let left=row.amount;const shown:(Line&{inSheet:boolean;shown:string;by:string})[]=[];
 // Balance after is counted here, so the salary sheet's amount counts even where the schedule had the month as not recovered.
 for(const line of row.schedule.lines){const inSheet=line.month===salaryMonth&&(line.status==='Due'||line.status==='Foreclosure'||(line.status==='Not recovered'&&row.d.sheet>0));
  if(left<=0.005&&line.status!=='Recovered')break;const amount=inSheet?row.d.sheet:line.status==='Due'||line.status==='Foreclosure'?Math.min(line.amount,left):line.amount;
  left=round(Math.max(0,left-amount));const status=inSheet?'In salary sheet':line.status;
  shown.push({...line,amount,balance:left,inSheet,shown:status,by:line.sources?.join(', ')||(status==='Not recovered'?'nothing taken':status==='Recovered'?'':'salary')});}
 return shown;
}
export type MonthLine={row:Row;opening:number;given:number;due:number;recovered:number;sheet:number;short:number;closing:number;projected:boolean};
/** A loan in one month: opening + given − recovered − in salary sheet = closing (a month not yet in salary: closing at the due). */
export function monthLine(row:Row,month:string,salaryMonth:string):MonthLine|null{
 if(row.cancelledAt||!isApproved(row))return null;
 const issued=row.issueDate.slice(0,7);
 if(issued>month)return null;
 const live=liveRecs(row);
 // Before the month: what is recorded, and what the schedule still has to take in the salary month in progress and
 // later (its Due lines start at that month), so each month's opening is the month before's closing.
 const toCome=row.schedule.lines.filter(l=>(l.status==='Due'||l.status==='Foreclosure'));
 const before=total(live.filter(r=>r.month<month),r=>r.amount)+(salaryMonth<month?row.d.sheet:0)
  +total(toCome.filter(l=>l.month>salaryMonth&&l.month<month),l=>l.amount);
 const opening=issued<month?round(Math.max(0,row.amount-before)):0,given=issued===month?row.amount:0,balance=round(opening+given);
 if(balance<=0.005)return null;
 const these=live.filter(r=>r.month===month),recovered=total(these,r=>r.amount);
 const foreclosed=these.find(r=>r.note==='Foreclosure'),planned=toCome.find(l=>l.month===month);
 const due=round(foreclosed?foreclosed.amount:planned&&!these.length?planned.amount:target(row,month,balance));
 const sheet=month===salaryMonth?row.d.sheet:0;
 const projected=month>salaryMonth&&!these.length;
 const closing=round(Math.max(0,projected?balance-due:balance-recovered-sheet));
 const short=month<salaryMonth?round(Math.max(0,due-recovered)):0;
 return {row,opening,given,due,recovered,sheet,short,closing,projected};
}
export type DayEntry={day:string;kind:'Given'|'Recovered'|'Foreclosure'|'EMI changed'|'Cancelled'|'Recovery removed';row:Row;given:number;recovered:number;details:string;by:string};
/** Everything that happened to the loans, by India day (imported openings are not money received that day: left out). */
export function dayEntries(rows:Row[]):DayEntry[]{
 const out:DayEntry[]=[];
 for(const row of rows){
  if(!isApproved(row))continue;
  out.push({day:row.issueDate,kind:'Given',row,given:row.amount,recovered:0,details:`${row.type}${row.purpose?' · '+row.purpose:''} · sanctioned ${dmy(row.sanctionDate)}`,by:row.addedBy});
  for(const r of row.recoveries||[]){
   if(r.source===OPENING_SOURCE)continue;
   out.push({day:indiaDay(r.addedAt),kind:r.note==='Foreclosure'?'Foreclosure':'Recovered',row,given:0,recovered:r.amount,
    details:`${r.source} · for ${monthText(r.month)}${r.ref?' · '+r.ref:''}${r.note&&r.note!=='Foreclosure'?' · '+r.note:''}${r.removedAt?' (removed later)':''}`,by:r.addedBy});
   if(r.removedAt)out.push({day:indiaDay(r.removedAt),kind:'Recovery removed',row,given:0,recovered:-r.amount,details:`${rupees(r.amount)} for ${monthText(r.month)} · ${r.removeReason}`,by:r.removedBy});
  }
  for(const p of (row.plan||[]).slice(1))out.push({day:indiaDay(p.at),kind:'EMI changed',row,given:0,recovered:0,details:`${rupees(p.emi)} from ${monthText(p.from)} · ${p.reason}`,by:p.by});
  if(row.foreclosure?.mode==='Salary deduction')out.push({day:indiaDay(row.foreclosure.at),kind:'Foreclosure',row,given:0,recovered:0,details:`Set for the ${monthText(row.foreclosure.month)} salary · ${rupees(row.foreclosure.amount)}`,by:row.foreclosure.by});
  if(row.cancelledAt)out.push({day:indiaDay(row.cancelledAt),kind:'Cancelled',row,given:0,recovered:0,details:row.cancelReason,by:row.cancelledBy});
 }
 return out.filter(e=>e.day).sort((a,b)=>b.day.localeCompare(a.day)||a.row.name.localeCompare(b.row.name));
}

/** What the new entry will recover, as the server will count it (shown before saving). */
export function newEntryPlan(draft:Draft):{text:string;error:string}{
 const amount=Number(draft.amount);
 if(!(amount>0)||!draft.startMonth) return {text:'',error:''};
 if(draft.type==='Salary Advance'&&draft.months!=='N'){
  if(draft.months==='1') return {text:`${monthText(draft.startMonth)}: ${rupees(amount)} (whole advance in one month)`,error:''};
  const first=Number(draft.firstPart);
  if(!(first>0)||first>=amount) return {text:'',error:`First month's part must be more than ₹0 and less than ${rupees(amount)}.`};
  return {text:`${monthText(draft.startMonth)}: ${rupees(first)} · ${monthText(addMonth(draft.startMonth,1))}: ${rupees(round(amount-first))} (rest)`,error:''};
 }
 const n=Number(draft.instalments);
 if(!Number.isInteger(n)||n<1) return {text:'',error:''};
 const emi=Number(draft.emi)||Math.ceil(amount/n*100)/100;
 if(emi>amount) return {text:'',error:'The EMI cannot be more than the amount.'};
 const count=Math.ceil(round(amount/emi*100)/100-1e-9),last=round(amount-emi*(count-1));
 return {text:`${count} instalment${count===1?'':'s'} of ${rupees(emi)}${last!==emi?` (last ${rupees(last)})`:''}, ${monthText(draft.startMonth)} to ${monthText(addMonth(draft.startMonth,count-1))}`,error:''};
}
/** The entry's fields, for New entry and Edit. With lockMoney, type, amount, first month and instalments are shown but not changed. */
function EntryFields({draft,set,lockMoney=false}:{draft:Draft;set:(key:keyof Draft)=>(event:{target:{value:string}})=>void;lockMoney?:boolean}){
 return <div className="la-form">
   <label>Type<select value={draft.type} disabled={lockMoney} onChange={set('type')}>{TYPES.map(t=><option key={t}>{t}</option>)}</select></label>
   <label>Purpose<input maxLength={200} value={draft.purpose} placeholder="Medical, marriage, house repair…" onChange={set('purpose')}/></label>
   <label>Amount (₹)<input type="number" required min={0.01} step={0.01} inputMode="decimal" value={draft.amount} disabled={lockMoney} onChange={set('amount')}/></label>
   <label>Sanction date<input type="date" required value={draft.sanctionDate} onChange={set('sanctionDate')}/></label>
   <label>Issue (disbursement) date<input type="date" required min={draft.sanctionDate||undefined} value={draft.issueDate} onChange={set('issueDate')}/></label>
   <label>First deduction month<input type="month" required value={draft.startMonth} disabled={lockMoney} onChange={set('startMonth')}/></label>
   {draft.type==='Salary Advance'&&<label>Recover in<select value={draft.months} disabled={lockMoney} onChange={set('months')}><option value="1">1 month</option><option value="2">2 months</option><option value="N">More months (EMI)</option></select></label>}
   {draft.type==='Salary Advance'&&draft.months!=='N'?(draft.months==='2'&&<label>First month's part (₹)<input type="number" required min={0.01} step={0.01} value={draft.firstPart} disabled={lockMoney} onChange={set('firstPart')}/></label>):<>
    <label>No. of instalments<input type="number" required min={1} max={120} step={1} value={draft.instalments} disabled={lockMoney} onChange={set('instalments')}/></label>
    <label>Instalment / EMI (₹)<input type="number" min={0.01} step={0.01} value={draft.emi} placeholder="auto = amount ÷ instalments" disabled={lockMoney} onChange={set('emi')}/></label>
   </>}
   <label className="la-wide">Remarks<input maxLength={500} value={draft.remarks} placeholder="Optional" onChange={set('remarks')}/></label>
  </div>;
}
/** What the server takes for an entry (New entry and Edit). */
const entryBody=(draft:Draft)=>({type:draft.type,purpose:draft.purpose,sanctionDate:draft.sanctionDate,issueDate:draft.issueDate,amount:Number(draft.amount),
 startMonth:draft.startMonth,remarks:draft.remarks,...(draft.type==='Salary Advance'&&draft.months!=='N'?{months:Number(draft.months),...(draft.months==='2'?{firstPart:Number(draft.firstPart)}:{})}
  :{...(draft.type==='Salary Advance'?{months:'N'}:{}),instalments:Number(draft.instalments),emi:draft.emi?Number(draft.emi):''})});
/** A saved entry as the form shows it. */
export const draftOf=(loan:{type:string;purpose:string;sanctionDate:string;issueDate:string;amount:number;startMonth:string;instalments:number;emi:number;firstPart:number;remarks:string}):Draft=>{
 const split=isSplit(loan);
 return {type:loan.type,purpose:loan.purpose,sanctionDate:loan.sanctionDate,issueDate:loan.issueDate,amount:String(loan.amount),instalments:String(loan.instalments),
  emi:split?'':String(loan.emi),startMonth:loan.startMonth,months:loan.type!=='Salary Advance'?'1':!split?'N':loan.firstPart<loan.amount?'2':'1',
  firstPart:split&&loan.firstPart<loan.amount?String(loan.firstPart):'',remarks:loan.remarks};
};

const STATUS_CLASS:Record<string,string>={Active:'la-p-act','Not started':'la-p-ns',Closed:'la-p-cl',Foreclosed:'la-p-fc',Cancelled:'la-p-can','Closes on approval':'la-p-app',
 Recovered:'la-p-cl','In salary sheet':'la-p-app',Due:'la-p-due',Foreclosure:'la-p-fc','Not recovered':'la-p-miss',Given:'la-p-due','EMI changed':'la-p-app','Recovery removed':'la-p-miss'};
const Pill=({children}:{children:string})=><span className={'la-pill '+(STATUS_CLASS[children]||'')}>{children}</span>;
type Tab='register'|'month'|'site'|'day';
type Panel=null|'edit'|'emi'|'foreclose'|'undo'|'recover'|'cancel'|'delete';
type Sort={key:string;dir:1|-1};
type ListView={title:string;rows:Row[]};

function Overlay({label,onClose,children,wide=false}:{label:string;onClose:()=>void;children:ReactNode;wide?:boolean}){
 return <div className="la-shade" onClick={event=>{if(event.target===event.currentTarget)onClose();}}>
  <div className={'la-box'+(wide?' la-box-wide':'')} role="dialog" aria-modal="true" aria-label={label}>
   <button type="button" className="la-x" aria-label={'Close '+label} onClick={onClose}><X/></button>{children}</div></div>;
}

export default function LoanAdvances({grant}:{grant:string}){
 const[approverOnly,setApproverOnly]=useState(false),[decideRemark,setDecideRemark]=useState('');
 const[loans,setLoans]=useState<Loan[]>([]),[today,setToday]=useState(''),[salaryMonthRaw,setSalaryMonth]=useState(''),[showCancelled,setShowCancelled]=useState(false);
 const[loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[error,setError]=useState(''),[message,setMessage]=useState('');
 const[tab,setTab]=useState<Tab>('register'),[sites,setSites]=useState<string[]>([]),[siteMenu,setSiteMenu]=useState(false),[query,setQuery]=useState('');
 const[typeFilter,setTypeFilter]=useState(''),[statusFilter,setStatusFilter]=useState(''),[issuedFrom,setIssuedFrom]=useState(''),[issuedTo,setIssuedTo]=useState('');
 const[sort,setSort]=useState<Sort>({key:'issueDate',dir:-1});
 const[month,setMonth]=useState(''),[monthShow,setMonthShow]=useState('all'),[groupBySite,setGroupBySite]=useState(true),[siteMonth,setSiteMonth]=useState('');
 const[dayFrom,setDayFrom]=useState(''),[dayTo,setDayTo]=useState(''),[dayKind,setDayKind]=useState('');
 const[openId,setOpenId]=useState<string|null>(null),[panel,setPanel]=useState<Panel>(null),[act,setAct]=useState<Record<string,string>>({}),[editDraft,setEditDraft]=useState(blank);
 const[list,setList]=useState<ListView|null>(null),[importing,setImporting]=useState(false);
 const[deleting,setDeleting]=useState<{id:string;reason:string}|null>(null);
 const[adding,setAdding]=useState(false),[find,setFind]=useState(''),[people,setPeople]=useState<Person[]|null>(null),[picked,setPicked]=useState<Person|null>(null),[draft,setDraft]=useState(blank);

 async function load(cancelled=showCancelled){
  setLoading(true);
  try{const result=await api<{loans:Loan[];today:string;salaryMonth?:string;approverOnly?:boolean}>(grant,'loans'+(cancelled?'?cancelled=1':''));setLoans(result.loans);setApproverOnly(!!result.approverOnly);setToday(result.today);setSalaryMonth(result.salaryMonth||'');}
  catch(e){setError((e as Error).message);}finally{setLoading(false);}
 }
 useEffect(()=>{void load(showCancelled);},[grant,showCancelled]);
 const salaryMonth=salaryMonthRaw||(today?addMonth(today.slice(0,7),-1):'');
 const nextMonth=salaryMonth?addMonth(salaryMonth,1):'';
 useEffect(()=>{
  if(!salaryMonth)return;
  setMonth(m=>m||salaryMonth);setSiteMonth(m=>m||salaryMonth);
  setDayFrom(d=>d||salaryMonth+'-01');setDayTo(d=>d||today);
 },[salaryMonth,today]);

 const rows:Row[]=useMemo(()=>loans.map(loan=>({...loan,d:derive(loan,salaryMonth)})),[loans,salaryMonth]);
 const siteNames=useMemo(()=>[...new Set(rows.map(r=>r.d.site).filter(Boolean))].sort((a,b)=>a.localeCompare(b)),[rows]);
 const scoped=rows.filter(r=>(!sites.length||sites.includes(r.d.site))&&
  matchesSmartSearch(query,r.employeeId,r.name,r.d.site,r.site,r.purpose,r.remarks));
 const active=scoped.filter(r=>!r.cancelledAt&&isApproved(r));
 const waiting=scoped.filter(isWaiting),forMe=rows.filter(r=>r.canDecide);
 const open=rows.find(r=>r.id===openId)||null;
 const months=useMemo(()=>{
  if(!salaryMonth)return [] as string[];
  const first=[...rows.map(r=>r.issueDate.slice(0,7)),salaryMonth].sort()[0],last=addMonth(salaryMonth,7),out:string[]=[];
  for(let m=first;m<=last;m=addMonth(m,1))out.push(m);
  return out.reverse();
 },[rows,salaryMonth]);

 /* ----- headline figures, each opens its list ----- */
 const running=active.filter(r=>r.d.pending>0.005);
 const kpis:{label:string;value:string;note:string;rows:Row[];bad?:boolean}[]=[
  {label:'Active lines',value:running.length.toLocaleString('en-IN'),note:`${new Set(running.map(r=>r.employeeId)).size} employees`,rows:running},
  {label:'Sanctioned',value:rupees(total(active,r=>r.amount)),note:`${active.length} lines (not cancelled)`,rows:active},
  {label:'Recovered',value:rupees(total(active,r=>r.d.recovered)),note:'approved salary, payroll, cash, bank',rows:active.filter(r=>r.d.recovered>0)},
  {label:`In ${monthText(salaryMonth)} salary sheet`,value:rupees(total(active,r=>r.d.sheet)),note:'waiting for approval',rows:active.filter(r=>r.d.sheet>0)},
  {label:'Pending',value:rupees(total(active,r=>r.d.pending)),note:'after the sheet is approved',rows:running},
  {label:`Due in ${monthText(nextMonth)}`,value:rupees(total(active,r=>r.d.next?.month===nextMonth?r.d.next.amount:0)),note:'next salary',rows:active.filter(r=>r.d.next?.month===nextMonth)},
  {label:'Waiting for approval',value:String(waiting.length),note:forMe.length?`${forMe.length} waiting for you`:'Office HR → RHR → Director',rows:waiting,bad:forMe.length>0},
  {label:'Short / missed months',value:String(active.reduce((s,r)=>s+r.d.missed,0)),note:'past months with nothing taken',rows:active.filter(r=>r.d.missed>0),bad:active.some(r=>r.d.missed>0)},
 ];

 /* ----- Register ----- */
 const register=scoped.filter(r=>(!typeFilter||r.type===typeFilter)&&(!statusFilter||r.d.status===statusFilter)&&(!issuedFrom||r.issueDate>=issuedFrom)&&(!issuedTo||r.issueDate<=issuedTo));
 const sortValue=(r:Row,key:string):string|number=>({site:r.d.site,emiNow:r.d.emiNow,recovered:r.d.recovered,sheet:r.d.sheet,pending:r.d.pending,next:r.d.next?.month||'9999',end:r.d.end,status:r.d.status} as Record<string,string|number>)[key]??(r[key as keyof Loan] as string|number)??'';
 const sorted=[...register].sort((a,b)=>{const x=sortValue(a,sort.key),y=sortValue(b,sort.key);return (typeof x==='number'&&typeof y==='number'?x-y:String(x).localeCompare(String(y)))*sort.dir;});
 const registerLive=register.filter(r=>!r.cancelledAt);
 const REGISTER_COLUMNS:[string,string,boolean?][]=[['#',''],['Employee ID','employeeId'],['Name','name'],['Site','site'],['Type','type'],['Purpose','purpose'],['Issue date','issueDate'],
  ['Amount','amount',true],['EMI now','emiNow',true],['Recovered','recovered',true],['In salary sheet','sheet',true],['Pending','pending',true],['Next due','next'],['Ends','end'],['Status','status']];

 /* ----- Month view ----- */
 const monthLines=month?scoped.map(r=>monthLine(r,month,salaryMonth)).filter((l):l is MonthLine=>!!l)
  .filter(l=>monthShow==='all'||(monthShow==='due'&&l.due>0)||(monthShow==='short'&&l.short>0)||(monthShow==='given'&&l.given>0))
  .sort((a,b)=>a.row.d.site.localeCompare(b.row.d.site)||a.row.name.localeCompare(b.row.name)):[];
 const monthTotals=(items:MonthLine[])=>({opening:total(items,l=>l.opening),given:total(items,l=>l.given),due:total(items,l=>l.due),recovered:total(items,l=>l.recovered),
  sheet:total(items,l=>l.sheet),short:total(items,l=>l.short),closing:total(items,l=>l.closing)});
 const monthCells=(t:ReturnType<typeof monthTotals>,projected=false)=><><td className="la-n">{rupees(t.opening)}</td><td className="la-n">{dash(t.given)}</td><td className="la-n">{dash(t.due)}</td>
  <td className="la-n">{dash(t.recovered)}</td><td className="la-n la-warn">{dash(t.sheet)}</td><td className={'la-n'+(t.short?' la-bad':'')}>{dash(t.short)}</td>
  <td className="la-n">{projected?<i>{rupees(t.closing)}</i>:rupees(t.closing)}</td></>;

 /* ----- Site summary ----- */
 const siteColumns:{label:string;value:(items:Row[])=>number;rows:(items:Row[])=>Row[];money:boolean}[]=[
  {label:'Employees',value:a=>new Set(a.filter(r=>r.d.pending>0.005).map(r=>r.employeeId)).size,rows:a=>a.filter(r=>r.d.pending>0.005),money:false},
  {label:'Active lines',value:a=>a.filter(r=>r.d.pending>0.005).length,rows:a=>a.filter(r=>r.d.pending>0.005),money:false},
  {label:'Sanctioned',value:a=>total(a,r=>r.amount),rows:a=>a,money:true},
  {label:'Recovered',value:a=>total(a,r=>r.d.recovered),rows:a=>a.filter(r=>r.d.recovered>0),money:true},
  {label:'In salary sheet',value:a=>total(a,r=>r.d.sheet),rows:a=>a.filter(r=>r.d.sheet>0),money:true},
  {label:'Pending',value:a=>total(a,r=>r.d.pending),rows:a=>a.filter(r=>r.d.pending>0.005),money:true},
  {label:`Given in ${monthText(siteMonth)}`,value:a=>total(a,r=>r.issueDate.slice(0,7)===siteMonth?r.amount:0),rows:a=>a.filter(r=>r.issueDate.slice(0,7)===siteMonth),money:true},
  {label:`Due in ${monthText(siteMonth)}`,value:a=>total(a,r=>monthLine(r,siteMonth,salaryMonth)?.due||0),rows:a=>a.filter(r=>(monthLine(r,siteMonth,salaryMonth)?.due||0)>0),money:true},
  {label:`Taken in ${monthText(siteMonth)}`,value:a=>total(a,r=>{const l=monthLine(r,siteMonth,salaryMonth);return l?l.recovered+l.sheet:0;}),
   rows:a=>a.filter(r=>{const l=monthLine(r,siteMonth,salaryMonth);return !!l&&l.recovered+l.sheet>0;}),money:true},
 ];
 const siteGroups=(sites.length?siteNames.filter(s=>sites.includes(s)):siteNames).map(site=>({site,rows:active.filter(r=>r.d.site===site)})).filter(g=>g.rows.length);

 /* ----- Day book ----- */
 const entries=dayEntries(scoped).filter(e=>(!dayFrom||e.day>=dayFrom)&&(!dayTo||e.day<=dayTo)&&(!dayKind||e.kind===dayKind));
 const entryDays=[...new Set(entries.map(e=>e.day))];
 function quickRange(range:string){
  if(!today)return;
  const shift=(days:number)=>{const d=new Date(today+'T00:00:00Z');d.setUTCDate(d.getUTCDate()+days);return d.toISOString().slice(0,10);};
  const lastDay=(ym:string)=>`${ym}-${String(new Date(Date.UTC(Number(ym.slice(0,4)),Number(ym.slice(5,7)),0)).getUTCDate()).padStart(2,'0')}`;
  if(range==='today'){setDayFrom(today);setDayTo(today);}
  if(range==='week'){setDayFrom(shift(-6));setDayTo(today);}
  if(range==='month'){setDayFrom(today.slice(0,8)+'01');setDayTo(today);}
  if(range==='last'){const m=addMonth(today.slice(0,7),-1);setDayFrom(m+'-01');setDayTo(lastDay(m));}
 }

 const siteLabel=!sites.length?'All sites':sites.length===1?sites[0]:`${sites.length} sites`;

 /* ----- Export what is on screen ----- */
 async function exportTab(){
  try{
   if(tab==='register'){
    const columns=['Employee ID','Name','Designation','Site','Given at site','Type','Purpose','Sanction date','Issue date','Amount','First deduction','EMI now','Recovered','In salary sheet','Pending','Next due month','Next due','Ends','Status','Remarks'];
    await downloadExcel(`Loan-and-Advances-Register-${today}.xlsx`,columns,sorted.map(r=>({'Employee ID':r.employeeId,Name:r.name,Designation:r.designation,Site:r.d.site,'Given at site':r.site,Type:r.type,
     Purpose:r.purpose,'Sanction date':dmy(r.sanctionDate),'Issue date':dmy(r.issueDate),Amount:r.amount,'First deduction':monthText(r.startMonth),'EMI now':r.d.emiNow,Recovered:r.d.recovered,
     'In salary sheet':r.d.sheet,Pending:r.d.pending,'Next due month':r.d.next?monthText(r.d.next.month):'','Next due':r.d.next?.amount??'','Ends':r.cancelledAt?'':monthText(r.d.end),Status:r.d.status,Remarks:r.remarks})),{title:'Loan and Advances · Register'});
   }else{
    const sheet=tabSheet()!;
    await downloadExcel(`Loan-and-Advances-${sheet.file}.xlsx`,sheet.columns,sheet.rows,{title:`Loan and Advances · ${sheet.name}`});
   }
  }catch(e){setError((e as Error).message);}
 }

 /* Each tab's own lines: the same for its Export to Excel, its Print/Export and the first sheet of its full details. */
 const MONTH_COLUMNS=['Employee ID','Name','Site','Type','Opening','Given this month','Due','Recovered','In salary sheet','Short / missed','Closing'];
 const SITE_COLUMNS=['Site',...siteColumns.map(c=>c.label),'Recovered so far (%)'];
 const DAY_COLUMNS=['Date','What','Employee ID','Name','Site','Type','Given','Recovered','Details','By'];
 const monthSheet=():TabSheet=>({name:`Month view ${monthText(month)}`,file:month,columns:MONTH_COLUMNS,rows:monthLines.map(l=>({'Employee ID':l.row.employeeId,Name:l.row.name,
  Site:l.row.d.site,Type:l.row.type,Opening:l.opening,'Given this month':l.given,Due:l.due,Recovered:l.recovered,'In salary sheet':l.sheet,'Short / missed':l.short,Closing:l.closing}))});
 const siteSheet=():TabSheet=>({name:`Site summary ${monthText(siteMonth)}`,file:`Sites-${siteMonth}`,columns:SITE_COLUMNS,rows:siteGroups.map(g=>{
  const sanctioned=siteColumns[2].value(g.rows),got=siteColumns[3].value(g.rows)+siteColumns[4].value(g.rows);
  return {Site:g.site,...Object.fromEntries(siteColumns.map(c=>[c.label,c.value(g.rows)])),'Recovered so far (%)':sanctioned?Math.round(got/sanctioned*100):0};})});
 const daySheet=():TabSheet=>({name:'Day book',file:`Day-book-${dayFrom}-to-${dayTo}`,columns:DAY_COLUMNS,rows:entries.map(e=>({Date:dmy(e.day),What:e.kind,'Employee ID':e.row.employeeId,
  Name:e.row.name,Site:e.row.d.site,Type:e.row.type,Given:e.given||'',Recovered:e.recovered||'',Details:e.details,By:e.by}))});
 const tabSheet=()=>tab==='month'?monthSheet():tab==='site'?siteSheet():tab==='day'?daySheet():undefined;
 /* The loans behind the tab's lines, each once, in the tab's order. */
 const tabLoans=():Row[]=>[...new Map((tab==='month'?monthLines.map(l=>l.row):tab==='site'?siteGroups.flatMap(g=>g.rows):tab==='day'?entries.map(e=>e.row):sorted).map(r=>[r.id,r])).values()];

 /* Full details of the lines of the tab open (owner, 15 Dec 2026: "need the download option with full details" on the
    Register, then "add the same download to the other loan tabs"): on Month view, Site summary and Day book the tab's own
    sheet first, then the Register's five sheets for the loans behind it. */
 async function exportFull(){
  setError('');
  try{await downloadLoanWorkbook(tabLoans(),salaryMonth,today,tabSheet());}catch(e){setError((e as Error).message);}
 }
 const tabToolbar=(title:string,subtitle:string,columns:string[],sheet:()=>TabSheet)=>{const spColumns=columns.map(c=>({key:c,label:c}));
  return <SmartPrintToolbar title={title} subtitle={subtitle} list={listKey(title,spColumns)} columns={spColumns} disabled={loading}
   note="The lines of this tab. Full details (all sheets) adds each loan's details, who approved it, month by month, recoveries and EMI changes."
   read={()=>sheetLines(sheet())} moreExcel={{label:'Full details (all sheets)',run:exportFull}}/>;};
 const registerSubtitle=[siteLabel,typeFilter||'All types',statusFilter||'All status',issuedFrom||issuedTo?`issued ${issuedFrom?dmy(issuedFrom):'…'} to ${issuedTo?dmy(issuedTo):'…'}`:'',query.trim()?`search "${query.trim()}"`:''].filter(Boolean).join(' · ');

 /* ----- New entry ----- */
 const set=(key:keyof Draft)=>(event:{target:{value:string}})=>setDraft(current=>({...current,[key]:event.target.value}));
 const setE=(key:keyof Draft)=>(event:{target:{value:string}})=>setEditDraft(current=>({...current,[key]:event.target.value}));
 const setA=(key:string)=>(event:{target:{value:string}})=>setAct(current=>({...current,[key]:event.target.value}));
 async function search(event:FormEvent){
  event.preventDefault();
  const text=find.trim();
  if(text.length<2){setError('Type an Employee ID or at least two letters of the name.');return;}
  setBusy(true);setError('');setPicked(null);
  try{setPeople((await api<{employees:Person[]}>(grant,'loans?find='+encodeURIComponent(text))).employees);}
  catch(e){setError((e as Error).message);}finally{setBusy(false);}
 }
 const plan=newEntryPlan(draft);
 async function add(event:FormEvent){
  event.preventDefault();
  if(!picked||busy||plan.error)return;
  setBusy(true);setError('');setMessage('');
  try{
   const result=await api<{id:string;name:string;employeeId:string;type:string;amount:number;waitingFor?:string;approvers?:string[]}>(grant,'loans','POST',{employeeId:picked.employeeId,...entryBody(draft)});
   setMessage(`${result.type} of ${rupees(result.amount)} saved for ${result.name} (${result.employeeId}).${result.waitingFor?` Sent to ${result.waitingFor}${result.approvers?.length?' ('+result.approvers.join(', ')+')':''} for approval; nothing is deducted until the Director approves.`:''}`);
   closeAdd();setOpenId(result.id);setPanel(null);
   await load();
  }catch(e){setError((e as Error).message);}finally{setBusy(false);}
 }
 function closeAdd(){setAdding(false);setPicked(null);setPeople(null);setFind('');setDraft(blank);setDeleting(null);}
 /** Delete (permanently) a line that has nothing recovered: the line is gone, the audit keeps it. */
 async function deleteLine(row:Row,reason:string){
  if(busy)return;
  setBusy(true);setError('');setMessage('');
  try{await api(grant,`loans/${row.id}`,'POST',{action:'delete',reason});
   setMessage(`${row.type} of ${rupees(row.amount)} of ${row.name} (${row.employeeId}) deleted permanently.`);
   setDeleting(null);if(openId===row.id){setOpenId(null);setPanel(null);}await load();}
  catch(e){setError((e as Error).message);}finally{setBusy(false);}
 }
 const runningOf=(employeeId:string)=>rows.filter(r=>r.employeeId===employeeId&&!r.cancelledAt&&r.d.pending>0.005);

 /* ----- Card actions ----- */
 function openCard(id:string){setOpenId(id);setPanel(null);setList(null);setError('');setDecideRemark('');}
 function closeCard(){if(!busy){setOpenId(null);setPanel(null);}}
 function openPanel(next:Panel){
  if(!open)return;
  const from=open.d.next?.month||nextMonth;
  setAct({from,emi:'',month:from,mode:next==='recover'?'Cash':'Salary deduction',ref:'',reason:'',amount:open.d.next?String(open.d.next.amount):'',note:''});
  if(next==='edit')setEditDraft(draftOf(open));
  setPanel(next);setError('');setMessage('');
 }
 async function decide(approve:boolean){
  if(!open||busy)return;
  setBusy(true);setError('');setMessage('');
  try{const r=await api<{statusText:string}>(grant,`loans/${open.id}`,'POST',{action:approve?'approve':'reject',remark:decideRemark});
   setMessage(approve?(r.statusText==='Approved'?'Approved. It is deducted from the first deduction month.':`Approved. Now ${r.statusText.toLowerCase()}.`):'Rejected.');setDecideRemark('');await load();}
  catch(e){setError((e as Error).message);}finally{setBusy(false);}
 }
 async function run(body:Record<string,unknown>,done:string){
  if(!open||busy)return;
  setBusy(true);setError('');setMessage('');
  try{await api(grant,`loans/${open.id}`,'POST',body);setMessage(done);setPanel(null);await load();}
  catch(e){setError((e as Error).message);}finally{setBusy(false);}
 }
 const emiPreview=()=>{
  if(!open)return '';
  // From a month after the salary month in progress, that month's sheet is taken first at the old EMI.
  const emi=Number(act.emi),pending=(act.from||nextMonth)>salaryMonth?open.d.pending:open.schedule.pending;
  if(!(emi>0))return 'Enter the new EMI.';
  if(emi>pending)return `The EMI cannot be more than the pending ${rupees(pending)}.`;
  const n=Math.ceil(round(pending/emi*100)/100-1e-9),last=round(pending-emi*(n-1));
  return `Pending ${rupees(pending)} → ${n} instalment${n===1?'':'s'} of ${rupees(emi)}${last!==emi?` (last ${rupees(last)})`:''}, ending ${monthText(addMonth(act.from||nextMonth,n-1))}. EMI now ${rupees(open.d.emiNow)}.`;
 };
 const instalmentBased=!!open&&!isSplit(open);
 const pendingOpen=!!open&&!open.cancelledAt&&open.schedule.pending>0;
 const moneyLocked=!!open&&(liveRecs(open).length>0||!!open.foreclosure);
 const editPlan=newEntryPlan(editDraft);
 const lockedRecovery=(r:Recovery)=>r.source==='Payroll'||r.source==='Pulse-II salary'||open?.foreclosure?.recoveryId===r.id;

 const loanLink=(r:Row)=><button type="button" className="la-name" onClick={event=>{event.stopPropagation();openCard(r.id);}} aria-label={`Open ${r.name} (${r.employeeId}), ${r.type} ${rupees(r.amount)}`}>{r.name}</button>;
 const actionRow=(label:string,disabled:boolean,onClick:()=>void,danger=false)=><div className="la-row">
  <button type="button" className={'la-btn '+(danger?'la-danger':'la-primary')} disabled={busy||disabled} onClick={onClick}>{label}</button>
  <button type="button" className="la-btn" disabled={busy} onClick={()=>setPanel(null)}>Close</button></div>;

 return <section className="la" aria-labelledby="loan-title">
  <div className="la-head">
   <div className="la-title"><span className="la-icon"><Landmark/></span><div><small>PAYROLL MANAGEMENT</small><h1 id="loan-title">Loan and Advances</h1>
    <p>Loans, advances and salary advances of Employee Master. Each month's due goes into the salary sheet and counts as recovered when the salary is approved (Pulse-II) or finalized (HR Pulse payroll).</p></div></div>
   <div className="la-acts">
    {!approverOnly&&<button type="button" className="la-btn la-primary" disabled={busy} onClick={()=>{setAdding(true);setError('');setMessage('');}}><Plus/> New entry</button>}
    {!approverOnly&&<button type="button" className="la-btn" disabled={busy} onClick={()=>{setImporting(true);setError('');setMessage('');}}><Upload/> Import from Excel</button>}
    <button type="button" className="la-btn" disabled={loading} onClick={()=>void exportTab()}><Download/> Export to Excel</button>
    <button type="button" className="la-btn" disabled={loading} title="The lines of this tab as filtered, with each loan's approvals, month by month, recoveries and EMI changes" onClick={()=>void exportFull()}><FileSpreadsheet/> Download full details</button>
    <button type="button" className="la-btn la-icon-btn" aria-label="Refresh the loan list" disabled={loading||busy} onClick={()=>void load()}><RefreshCw/></button>
   </div>
  </div>
  {error&&!open&&!adding&&<p className="error" role="alert">{error}</p>}{message&&!open&&<p className="la-ok" role="status">{message}</p>}
  {forMe.length>0&&<div className="la-card la-await" role="status"><b>{forMe.length} loan / advance entr{forMe.length===1?'y is':'ies are'} waiting for your approval.</b>
   <button type="button" className="la-btn la-primary la-sm" onClick={()=>setList({title:'Waiting for your approval',rows:forMe})}>Open the list</button></div>}

  <div className="la-card la-bar">
   <div className="la-field"><span id="la-site-label">Site</span>
    <div className="la-dd"><button type="button" className="la-dd-button" aria-expanded={siteMenu} aria-label={`Site: ${siteLabel}`} onClick={()=>setSiteMenu(v=>!v)}>{siteLabel} ▾</button>
     {siteMenu&&<div className="la-dd-menu" role="group" aria-label="Choose sites">
      <div className="la-dd-row"><button type="button" className="la-btn la-sm" onClick={()=>setSites([])}>All sites</button><button type="button" className="la-btn la-sm" onClick={()=>setSiteMenu(false)}>Done</button></div>
      {siteNames.map(site=><label key={site}><input type="checkbox" checked={sites.includes(site)} onChange={event=>{const on=event.target.checked;setSites(current=>on?[...current,site]:current.filter(s=>s!==site));}}/> {site}
       <small>{rows.filter(r=>r.d.site===site&&!r.cancelledAt).length}</small></label>)}
      {!siteNames.length&&<p className="la-mut">No site yet.</p>}
     </div>}</div></div>
   <label className="la-field">Search<input value={query} placeholder="Employee ID, name, site, purpose" data-smart-search onChange={event=>setQuery(event.target.value)}/></label>
   <label className="la-check"><input type="checkbox" checked={showCancelled} onChange={event=>setShowCancelled(event.target.checked)}/> Show cancelled</label>
   <span className="la-mut la-asof">{loading?'Loading…':<>Salary month in progress: <b>{monthText(salaryMonth)}</b> · today <b>{dmy(today)}</b></>}</span>
  </div>

  <div className="la-kpis">{kpis.map(k=><button type="button" key={k.label} className="la-kpi" onClick={()=>setList({title:k.label,rows:k.rows})}>
   <span>{k.label}</span><strong className={k.bad?'la-bad':''}>{k.value}</strong><small>{k.note}</small></button>)}</div>

  <div className="la-tabs" role="tablist" aria-label="Loan and Advances views">
   {([['register','Register'],['month','Month view'],['site','Site summary'],['day','Day book (date-wise)']] as [Tab,string][]).map(([key,label])=>
    <button key={key} type="button" role="tab" aria-selected={tab===key} className={tab===key?'on':''} onClick={()=>setTab(key)}>{label}</button>)}
  </div>

  {tab==='register'&&<div className="la-card" role="tabpanel" aria-label="Register">
   <div className="la-bar la-inner">
    <label className="la-field">Type<select value={typeFilter} onChange={e=>setTypeFilter(e.target.value)}><option value="">All types</option>{TYPES.map(t=><option key={t}>{t}</option>)}</select></label>
    <label className="la-field">Status<select value={statusFilter} onChange={e=>setStatusFilter(e.target.value)}><option value="">All status</option>{STATUSES.map(s=><option key={s}>{s}</option>)}</select></label>
    <label className="la-field">Issued from<input type="date" value={issuedFrom} onChange={e=>setIssuedFrom(e.target.value)}/></label>
    <label className="la-field">Issued to<input type="date" value={issuedTo} onChange={e=>setIssuedTo(e.target.value)}/></label>
    <button type="button" className="la-btn la-sm" onClick={()=>{setTypeFilter('');setStatusFilter('');setIssuedFrom('');setIssuedTo('');}}>Clear filters</button>
   </div>
   <div className="la-tools"><span className="la-count">{register.length.toLocaleString('en-IN')} line{register.length===1?'':'s'}</span><span className="la-mut">Click a line to open the employee card · click a heading to sort</span>
    <SmartPrintToolbar title="Loan and Advances register" subtitle={registerSubtitle} list={listKey('Loan and Advances register',LOAN_EXPORT_COLUMNS)} columns={LOAN_EXPORT_COLUMNS}
     disabled={loading} note="Every line of the Register as filtered, with who raised and approved it, when and the time taken."
     read={()=>({columns:LOAN_EXPORT_COLUMNS,rows:loanExportLines(sorted)})} moreExcel={{label:'Full details (all sheets)',run:exportFull}}/></div>
   <div className="la-scroll" role="region" aria-label="Loan and advance list" tabIndex={0}><table className="la-table" data-smart-print="manual">
    <thead><tr>{REGISTER_COLUMNS.map(([label,key,money])=><th key={label} scope="col" className={money?'la-n':''} aria-sort={key&&sort.key===key?(sort.dir>0?'ascending':'descending'):undefined}>
     {key?<button type="button" className="la-sort" onClick={()=>setSort(s=>({key,dir:s.key===key?(s.dir===1?-1:1):1}))}>{label}{sort.key===key?(sort.dir>0?' ▲':' ▼'):''}</button>:label}</th>)}</tr></thead>
    <tbody>{sorted.map((r,i)=><tr key={r.id} className={'la-click'+(r.cancelledAt?' la-cancelled':'')+(r.id===openId?' la-sel':'')} onClick={()=>openCard(r.id)}>
     <td>{i+1}</td><td>{r.employeeId}</td><td>{loanLink(r)}<br/><small>{r.designation||'—'}</small></td>
     <td>{r.d.site}{r.d.moved&&<><br/><small className="la-warn">given at {r.site}</small></>}</td><td>{r.type}{isSplit(r)&&<><br/><small>{r.firstPart<r.amount?'2 months':'1 month'}</small></>}</td>
     <td>{r.purpose||'—'}</td><td>{dmy(r.issueDate)}</td><td className="la-n">{rupees(r.amount)}</td><td className="la-n">{dash(r.d.emiNow)}</td>
     <td className="la-n">{dash(r.d.recovered)}</td><td className="la-n la-warn">{dash(r.d.sheet)}</td><td className="la-n"><b>{dash(r.d.pending)}</b></td>
     <td>{r.d.next?`${monthText(r.d.next.month)} · ${rupees(r.d.next.amount)}`:'—'}</td><td>{r.cancelledAt?'—':monthText(r.d.end)}</td>
     <td><Pill>{r.d.status}</Pill>{r.d.missed>0&&<><br/><small className="la-bad">{r.d.missed} month{r.d.missed>1?'s':''} not recovered</small></>}</td></tr>)}</tbody>
    {registerLive.length>0&&<tfoot><tr><td colSpan={7}>Total (not cancelled)</td><td className="la-n">{rupees(total(registerLive,r=>r.amount))}</td><td className="la-n">{rupees(total(registerLive,r=>r.d.emiNow))}</td>
     <td className="la-n">{rupees(total(registerLive,r=>r.d.recovered))}</td><td className="la-n">{rupees(total(registerLive,r=>r.d.sheet))}</td><td className="la-n">{rupees(total(registerLive,r=>r.d.pending))}</td><td colSpan={3}/></tr></tfoot>}
   </table>{!loading&&!sorted.length&&<p className="la-mut la-empty">{loans.length?'No line matches the filters.':'No loan or advance yet. Press New entry to add one.'}</p>}</div>
  </div>}

  {tab==='month'&&<div className="la-card" role="tabpanel" aria-label="Month view">
   <div className="la-bar la-inner">
    <label className="la-field">Month<select value={month} onChange={e=>setMonth(e.target.value)}>{months.map(m=><option key={m} value={m}>{monthText(m)}{m===salaryMonth?' (in progress)':''}</option>)}</select></label>
    <label className="la-field">Show<select value={monthShow} onChange={e=>setMonthShow(e.target.value)}><option value="all">Every line with a balance</option><option value="due">Only lines with a due</option>
     <option value="short">Only short / not recovered</option><option value="given">Only given this month</option></select></label>
    <label className="la-check"><input type="checkbox" checked={groupBySite} onChange={e=>setGroupBySite(e.target.checked)}/> Group by site</label>
   </div>
   <div className="la-tools"><span className="la-count">{monthLines.length} line{monthLines.length===1?'':'s'} in {monthText(month)}</span>
    <span className="la-mut">{month<salaryMonth?'Past month':month===salaryMonth?'Salary month in progress: "In salary sheet" waits for approval':'Not in salary yet: the closing is projected at the due'}</span>
    {tabToolbar('Loan and Advances month view',[monthText(month),siteLabel,query.trim()?`search "${query.trim()}"`:''].filter(Boolean).join(' · '),MONTH_COLUMNS,monthSheet)}</div>
   <div className="la-scroll" role="region" aria-label="Month view list" tabIndex={0}><table className="la-table" data-smart-print="manual">
    <thead><tr>{['#','Employee ID','Name','Site','Type'].map(h=><th key={h} scope="col">{h}</th>)}{['Opening','Given this month','Due','Recovered','In salary sheet','Short / missed','Closing'].map(h=><th key={h} scope="col" className="la-n">{h}</th>)}</tr></thead>
    <tbody>{(()=>{
     const line=(l:MonthLine,i:number)=><tr key={l.row.id} className="la-click" onClick={()=>openCard(l.row.id)}><td>{i}</td><td>{l.row.employeeId}</td><td>{loanLink(l.row)}</td><td>{l.row.d.site}</td><td>{l.row.type}</td>{monthCells(monthTotals([l]),l.projected)}</tr>;
     if(!groupBySite)return monthLines.map((l,i)=>line(l,i+1));
     let i=0;const out:ReactNode[]=[];
     for(const site of [...new Set(monthLines.map(l=>l.row.d.site))]){
      const these=monthLines.filter(l=>l.row.d.site===site);
      out.push(...these.map(l=>line(l,++i)));
      out.push(<tr key={'site-'+site} className="la-sub"><td colSpan={5}>{site} · {these.length} line{these.length===1?'':'s'}</td>{monthCells(monthTotals(these),these.every(l=>l.projected))}</tr>);
     }
     return out;
    })()}</tbody>
    {monthLines.length>0&&<tfoot><tr><td colSpan={5}>Total {monthText(month)}</td>{monthCells(monthTotals(monthLines),month>salaryMonth)}</tr></tfoot>}
   </table>{!loading&&!monthLines.length&&<p className="la-mut la-empty">No line in {monthText(month)} with these filters.</p>}</div>
   <p className="la-note">Opening + given − recovered − in salary sheet = closing. <b>Short / missed</b> is a past month where less than the due was taken (leave, no salary, salary on hold, sheet not approved yet). For a month not yet in salary the closing is projected at the due (in <i>italics</i>).</p>
  </div>}

  {tab==='site'&&<div className="la-card" role="tabpanel" aria-label="Site summary">
   <div className="la-bar la-inner"><label className="la-field">Month for the month columns<select value={siteMonth} onChange={e=>setSiteMonth(e.target.value)}>{months.map(m=><option key={m} value={m}>{monthText(m)}{m===salaryMonth?' (in progress)':''}</option>)}</select></label></div>
   <div className="la-tools"><span className="la-count">{siteGroups.length} site{siteGroups.length===1?'':'s'}</span><span className="la-mut">Every figure opens the loans behind it</span>
    {tabToolbar('Loan and Advances site summary',[`month columns ${monthText(siteMonth)}`,siteLabel,query.trim()?`search "${query.trim()}"`:''].filter(Boolean).join(' · '),SITE_COLUMNS,siteSheet)}</div>
   <div className="la-scroll" role="region" aria-label="Site summary list" tabIndex={0}><table className="la-table" data-smart-print="manual">
    <thead><tr><th scope="col">Site</th>{siteColumns.map(c=><th key={c.label} scope="col" className="la-n">{c.label}</th>)}<th scope="col">Recovered so far</th></tr></thead>
    <tbody>{siteGroups.map(g=>{const sanctioned=siteColumns[2].value(g.rows),got=siteColumns[3].value(g.rows)+siteColumns[4].value(g.rows),pct=sanctioned?Math.round(got/sanctioned*100):0;
     return <tr key={g.site}><td><b>{g.site}</b></td>{siteColumns.map(c=>{const v=c.value(g.rows);return <td key={c.label} className="la-n">
      <button type="button" className="la-link" aria-label={`${g.site} ${c.label}`} onClick={()=>setList({title:`${g.site} · ${c.label}`,rows:c.rows(g.rows)})}>{c.money?dash(v):v||'—'}</button></td>;})}
      <td><div className="la-meter"><i style={{width:pct+'%'}}/></div><small>{pct}%</small></td></tr>;})}</tbody>
    {siteGroups.length>0&&<tfoot><tr><td>{sites.length?'Chosen sites':'All sites'}</td>{siteColumns.map(c=>{const all=siteGroups.flatMap(g=>g.rows),v=c.value(all);return <td key={c.label} className="la-n">
     <button type="button" className="la-link" aria-label={`All sites ${c.label}`} onClick={()=>setList({title:`${sites.length?'Chosen sites':'All sites'} · ${c.label}`,rows:c.rows(all)})}>{c.money?dash(v):v||'—'}</button></td>;})}<td/></tr></tfoot>}
   </table>{!loading&&!siteGroups.length&&<p className="la-mut la-empty">No loan in these sites.</p>}</div>
   <p className="la-note">Every figure opens the loans behind it. A loan counts under the person's current site in Employee Master; one given at another site is marked on its card.</p>
  </div>}

  {tab==='day'&&<div className="la-card" role="tabpanel" aria-label="Day book">
   <div className="la-bar la-inner">
    <label className="la-field">From<input type="date" value={dayFrom} onChange={e=>setDayFrom(e.target.value)}/></label>
    <label className="la-field">To<input type="date" value={dayTo} onChange={e=>setDayTo(e.target.value)}/></label>
    <label className="la-field">What<select value={dayKind} onChange={e=>setDayKind(e.target.value)}><option value="">Everything</option>{['Given','Recovered','Foreclosure','EMI changed','Cancelled','Recovery removed'].map(k=><option key={k}>{k}</option>)}</select></label>
    <span className="la-quick">{[['today','Today'],['week','Last 7 days'],['month','This month'],['last','Last month']].map(([k,l])=><button key={k} type="button" className="la-btn la-sm" onClick={()=>quickRange(k)}>{l}</button>)}</span>
   </div>
   <div className="la-tools"><span className="la-count">{entries.length} entr{entries.length===1?'y':'ies'} · given {rupees(total(entries,e=>e.given))} · recovered {rupees(total(entries,e=>e.recovered))}</span>
    <span className="la-mut">Pulse-II salary deductions show on the day the salary was approved</span>
    {tabToolbar('Loan and Advances day book',[`${dmy(dayFrom)} to ${dmy(dayTo)}`,dayKind||'Everything',siteLabel,query.trim()?`search "${query.trim()}"`:''].filter(Boolean).join(' · '),DAY_COLUMNS,daySheet)}</div>
   <div className="la-scroll" role="region" aria-label="Day book list" tabIndex={0}><table className="la-table" data-smart-print="manual">
    <thead><tr>{['Date','What','Employee ID','Name','Site','Type'].map(h=><th key={h} scope="col">{h}</th>)}<th scope="col" className="la-n">Given</th><th scope="col" className="la-n">Recovered</th><th scope="col">Details</th><th scope="col">By</th></tr></thead>
    <tbody>{entryDays.flatMap(day=>{const these=entries.filter(e=>e.day===day);return [
     <tr key={'d-'+day} className="la-sub"><td colSpan={6}>{dmy(day)}</td><td className="la-n">{dash(total(these,e=>e.given))}</td><td className="la-n">{dash(total(these,e=>e.recovered))}</td><td colSpan={2}/></tr>,
     ...these.map((e,i)=><tr key={day+e.row.id+e.kind+i} className="la-click" onClick={()=>openCard(e.row.id)}><td>{dmy(e.day)}</td><td><Pill>{e.kind}</Pill></td><td>{e.row.employeeId}</td><td>{loanLink(e.row)}</td>
      <td>{e.row.d.site}</td><td>{e.row.type}</td><td className="la-n">{dash(e.given)}</td><td className="la-n">{dash(e.recovered)}</td><td><small>{e.details}</small></td><td><small>{e.by}</small></td></tr>)];})}</tbody>
    {entries.length>0&&<tfoot><tr><td colSpan={6}>Total {dmy(dayFrom)} to {dmy(dayTo)}</td><td className="la-n">{rupees(total(entries,e=>e.given))}</td><td className="la-n">{rupees(total(entries,e=>e.recovered))}</td><td colSpan={2}/></tr></tfoot>}
   </table>{!loading&&!entries.length&&<p className="la-mut la-empty">Nothing between these dates.</p>}</div>
   <p className="la-note">Recoveries brought in by the Excel import of the old loan report are not in the Day book: they were not received on the import day.</p>
  </div>}

  {list&&<Overlay label={list.title} onClose={()=>setList(null)} wide>
   <h2>{list.title} <small className="la-mut">· {list.rows.length} line{list.rows.length===1?'':'s'}</small></h2>
   <div className="la-scroll" role="region" aria-label={`${list.title} lines`}><table className="la-table" data-smart-print="off">
    <thead><tr>{['Employee ID','Name','Site','Type'].map(h=><th key={h} scope="col">{h}</th>)}{['Amount','Recovered','In salary sheet','Pending'].map(h=><th key={h} scope="col" className="la-n">{h}</th>)}<th scope="col">Next due</th><th scope="col">Status</th></tr></thead>
    <tbody>{list.rows.map(r=><tr key={r.id} className="la-click" onClick={()=>openCard(r.id)}><td>{r.employeeId}</td><td>{loanLink(r)}</td><td>{r.d.site}</td><td>{r.type}</td>
     <td className="la-n">{rupees(r.amount)}</td><td className="la-n">{dash(r.d.recovered)}</td><td className="la-n la-warn">{dash(r.d.sheet)}</td><td className="la-n"><b>{dash(r.d.pending)}</b></td>
     <td>{r.d.next?`${monthText(r.d.next.month)} · ${rupees(r.d.next.amount)}`:'—'}</td><td><Pill>{r.d.status}</Pill></td></tr>)}</tbody>
    {list.rows.length>0&&<tfoot><tr><td colSpan={4}>Total</td><td className="la-n">{rupees(total(list.rows,r=>r.amount))}</td><td className="la-n">{rupees(total(list.rows,r=>r.d.recovered))}</td>
     <td className="la-n">{rupees(total(list.rows,r=>r.d.sheet))}</td><td className="la-n">{rupees(total(list.rows,r=>r.d.pending))}</td><td colSpan={2}/></tr></tfoot>}
   </table>{!list.rows.length&&<p className="la-mut la-empty">None.</p>}</div>
   <p className="la-note">Click a line to open the employee card.</p>
  </Overlay>}

  {importing&&<Overlay label="Import from Excel" onClose={()=>setImporting(false)} wide><h2>Import from Excel</h2>
   <LoanImport grant={grant} notice={setMessage} done={()=>load()}/></Overlay>}

  {adding&&<Overlay label="New loan or advance" onClose={closeAdd} wide><h2>New loan / advance</h2>
   {error&&<p className="error" role="alert">{error}</p>}{message&&<p className="la-ok" role="status">{message}</p>}
   <form onSubmit={search} aria-label="Find employee in Employee Master" className="la-find">
    <label className="la-field">Employee ID or name<input value={find} maxLength={100} disabled={busy} placeholder="CMLL1234 or name" onChange={event=>setFind(event.target.value)}/></label>
    <button className="la-btn la-primary" disabled={busy||find.trim().length<2}><Search/> Find in Employee Master</button></form>
   {people&&!people.length&&<p className="la-mut">No employee of Employee Master matches. Check the Employee ID.</p>}
   {people&&people.length>0&&!picked&&<ul className="la-found" aria-label="Employees found">{people.map(person=>{const has=runningOf(person.employeeId);return <li key={person.employeeId+person.name}>
    <span><strong>{person.employeeId}</strong> {person.name} · {person.site} · {person.designation||'—'}
     {has.length>0&&<small className="la-warn"> · already has {has.length} running ({rupees(total(has,r=>r.d.pending))} pending)</small>}
     {has.length>0&&<ul className="la-running" aria-label={`Running lines of ${person.name}`}>{has.map(r=><li key={r.id}>
      <span>{r.type} {rupees(r.amount)} · issued {dmy(r.issueDate)} · {r.d.status} · pending {rupees(r.d.pending)}</span>
      {liveRecs(r).length?<small className="la-mut">recovered on it: cannot be deleted</small>
       :deleting?.id===r.id?<span className="la-del">
        <input aria-label="Why it is deleted" maxLength={500} value={deleting.reason} placeholder="Why it is deleted" disabled={busy} onChange={event=>setDeleting({id:r.id,reason:event.target.value})}/>
        <button type="button" className="la-btn la-sm la-danger" disabled={busy||deleting.reason.trim().length<5} onClick={()=>void deleteLine(r,deleting.reason)}>Delete permanently</button>
        <button type="button" className="la-btn la-sm" disabled={busy} onClick={()=>setDeleting(null)}>Back</button></span>
       :<button type="button" className="la-btn la-sm la-danger" disabled={busy} aria-label={`Delete ${r.type} ${rupees(r.amount)} of ${r.name}`} onClick={()=>{setDeleting({id:r.id,reason:''});setError('');setMessage('');}}>Delete</button>}
     </li>)}</ul>}</span>
    {person.status==='LEFT'?<em>(Has left)</em>:<button type="button" className="la-btn la-sm" disabled={busy} aria-label={`Select ${person.name} (${person.employeeId})`} onClick={()=>{setPicked(person);setError('');
     setDraft(d=>({...d,sanctionDate:d.sanctionDate||today,issueDate:d.issueDate||today,startMonth:d.startMonth||nextMonth}));}}>Select</button>}</li>;})}</ul>}
   {picked&&<form onSubmit={add} aria-label="Loan or advance form"><fieldset disabled={busy} className="la-fieldset">
    <p className="la-picked"><span><strong>{picked.employeeId}</strong> {picked.name} · {picked.site} · {picked.department||'—'} · {picked.designation||'—'}</span>
     <button type="button" className="la-btn la-sm" onClick={()=>setPicked(null)}>Choose another</button></p>
    <EntryFields draft={draft} set={set}/>
    <p className={'la-plan'+(plan.error?' la-plan-err':'')} aria-live="polite">{plan.error||plan.text||'Fill the amount and the first deduction month.'}</p>
    <button className="la-btn la-primary" disabled={busy||!plan.text||!!plan.error}><Plus/> Save {draft.type.toLowerCase()}</button>
   </fieldset></form>}
  </Overlay>}

  {open&&<div className="la-shade la-shade-light" onClick={event=>{if(event.target===event.currentTarget)closeCard();}}>
   <div className="la-panel" role="dialog" aria-modal="true" aria-label={`${open.type} of ${open.name}`}>
    <button type="button" className="la-x" aria-label="Close the employee card" onClick={closeCard}><X/></button>
    <small className="la-mut">{open.employeeId} · {open.designation||'—'}{open.department?' · '+open.department:''}{open.employeeStatus==='LEFT'?' · has left':''}</small>
    <h2>{open.name}</h2>
    <p className="la-mut">{open.d.site}{open.d.moved&&<span className="la-warn"> · given at {open.site}, moved since</span>}</p>
    <p>{open.type}{open.purpose?' · '+open.purpose:''} <Pill>{open.d.status}</Pill></p>
    <div className="la-facts">
     <div><span>Amount</span><b>{rupees(open.amount)}</b></div><div><span>Recovered</span><b className="la-good">{rupees(open.d.recovered)}</b></div>
     <div><span>In {monthText(salaryMonth)} salary sheet</span><b className="la-warn">{dash(open.d.sheet)}</b></div><div><span>Pending</span><b>{rupees(open.d.pending)}</b></div>
    </div>
    {(()=>{const pct=open.amount?Math.min(100,Math.round((open.d.recovered+open.d.sheet)/open.amount*100)):0;return <><div className="la-meter la-meter-big"><i style={{width:pct+'%'}}/></div>
     <small className="la-mut">{pct}% recovered (counting the salary sheet waiting for approval) · {open.cancelledAt?'cancelled':open.d.pending>0.005?`ends ${monthText(open.d.end)}`:'nothing pending'}</small></>;})()}
    {error&&<p className="error" role="alert">{error}</p>}{message&&<p className="la-ok" role="status">{message}</p>}
    {!open.cancelledAt&&!isApproved(open)&&<div className="la-action" role="group" aria-label="Approval">
     <h3>Approval: Office HR → RHR → Director</h3>
     <ol className="la-steps">{(()=>{const order=['OFFICE_HR','RHR','DIRECTOR'],at=order.indexOf(open.approvalStatus||''),trail=open.approval?.trail||[];
      // Only what happened since it was last sent (an edit sends it again from the start).
      const since=trail.slice(Math.max(0,trail.map(t=>t.action.startsWith('Raised')||t.action==='Edited and sent again').lastIndexOf(true)));
      return order.map((step,i)=>{const list=open.approval?.route?.[step==='OFFICE_HR'?'officeHr':step==='RHR'?'rhr':'directors']||[];
       const done=at>i,by=since.filter(t=>t.step===step&&t.action==='Approved').slice(-1)[0]||(step==='OFFICE_HR'?since[0]:undefined),now=at===i;
       return <li key={step} className={done?'done':now?'now':''}><b>{STEP_NAMES[step]}</b> <small>{done?(by?`✓ ${by.by}, ${when(by.at)}`:'✓'):now?`waiting: ${list.join(', ')||'nobody set'}`:list.join(', ')}</small></li>;});})()}</ol>
     {open.approvalStatus==='REJECTED'&&(()=>{const r=open.approval?.trail.filter(t=>t.action==='Rejected').slice(-1)[0];return r?<p className="la-bad">Rejected by {r.by}, {when(r.at)}: {r.remark}. Edit it to send it again.</p>:null;})()}
     {open.canDecide?<><label className="la-field">Remark{' '}<small className="la-mut">(needed to reject)</small><input maxLength={500} value={decideRemark} onChange={e=>setDecideRemark(e.target.value)}/></label>
      <div className="la-row"><button type="button" className="la-btn la-primary" disabled={busy} onClick={()=>void decide(true)}>Approve</button>
       <button type="button" className="la-btn la-danger" disabled={busy||decideRemark.trim().length<5} onClick={()=>void decide(false)}>Reject</button></div></>
      :isWaiting(open)&&<p className="la-mut">Nothing is deducted until the Director approves.</p>}
    </div>}
    {!open.cancelledAt&&<div className="la-actions" role="group" aria-label="Actions">
     {!approverOnly&&<button type="button" className="la-btn la-sm" disabled={busy} onClick={()=>openPanel('edit')}>Edit</button>}
     {isApproved(open)&&instalmentBased&&pendingOpen&&!open.foreclosure&&<button type="button" className="la-btn la-sm" disabled={busy} onClick={()=>openPanel('emi')}>Change EMI</button>}
     {isApproved(open)&&instalmentBased&&pendingOpen&&!open.foreclosure&&<button type="button" className="la-btn la-sm" disabled={busy} onClick={()=>openPanel('foreclose')}>Foreclose</button>}
     {isApproved(open)&&open.foreclosure&&<button type="button" className="la-btn la-sm" disabled={busy} onClick={()=>openPanel('undo')}>Cancel foreclosure</button>}
     {isApproved(open)&&pendingOpen&&<button type="button" className="la-btn la-sm" disabled={busy} onClick={()=>openPanel('recover')}>Record recovery</button>}
     {!approverOnly&&!liveRecs(open).length&&<button type="button" className="la-btn la-sm la-danger" disabled={busy} onClick={()=>openPanel('cancel')}>Cancel entry</button>}
     {!approverOnly&&!liveRecs(open).length&&<button type="button" className="la-btn la-sm la-danger" disabled={busy} onClick={()=>openPanel('delete')}>Delete</button>}
    </div>}
    {panel==='edit'&&<div className="la-action" role="group" aria-label="Edit entry"><h3>Edit {open.type.toLowerCase()}</h3>
     <EntryFields draft={editDraft} set={setE} lockMoney={moneyLocked}/>
     <p className={'la-plan'+(editPlan.error&&!moneyLocked?' la-plan-err':'')} aria-live="polite">{moneyLocked
      ?(open.foreclosure?'A foreclosure is set: cancel it to edit the type, amount, first month or instalments. Purpose, dates and remarks can be edited.'
       :'Something is already recovered: type, amount, first month and instalments stay; use Change EMI or Foreclose for the money. Purpose, dates and remarks can be edited.')
      :editPlan.error||(editPlan.text?editPlan.text+'. Saving starts the EMI plan again from the first month'+(open.approvalStatus==='REJECTED'?' and sends it for approval again.':'; a change of the amount or schedule sends it Office HR → RHR → Director again.'):'')}</p>
     <label className="la-field">Reason for the edit<input maxLength={500} value={act.reason} placeholder="Wrong amount typed, purpose corrected" onChange={setA('reason')}/></label>
     {actionRow('Save changes',act.reason.trim().length<5||(!moneyLocked&&(!editPlan.text||!!editPlan.error)),()=>void run({action:'edit',...entryBody(editDraft),reason:act.reason},'Entry edited.'))}
    </div>}
    {panel==='emi'&&<div className="la-action" role="group" aria-label="Change EMI"><h3>Change EMI</h3>
     <div className="la-form">
      <label>From month<input type="month" value={act.from} onChange={setA('from')}/></label>
      <label>New EMI (₹)<input type="number" min={0.01} step={0.01} value={act.emi} onChange={setA('emi')}/></label>
      <label>Reason<input maxLength={500} value={act.reason} placeholder="Employee's request, family need" onChange={setA('reason')}/></label>
     </div>
     <p className="la-plan" aria-live="polite">{emiPreview()}</p>
     {actionRow('Save EMI change',!(Number(act.emi)>0)||act.reason.trim().length<5,()=>void run({action:'emi',from:act.from,emi:Number(act.emi),reason:act.reason},`EMI changed to ${rupees(Number(act.emi))} from ${monthText(act.from)}.`))}
    </div>}
    {panel==='foreclose'&&<div className="la-action" role="group" aria-label="Foreclose"><h3>Foreclose</h3>
     <div className="la-form">
      <label>Foreclosure month<input type="month" value={act.month} onChange={setA('month')}/></label>
      <label>Paid by<select value={act.mode} onChange={setA('mode')}>{['Salary deduction','Cash','Bank transfer'].map(m=><option key={m}>{m}</option>)}</select></label>
      <label>Receipt no. / UTR{act.mode==='Salary deduction'?' (optional)':''}<input maxLength={100} value={act.ref} onChange={setA('ref')}/></label>
     </div>
     {(()=>{const after=act.mode==='Salary deduction'&&act.month>salaryMonth&&open.d.sheet>0,amount=after?open.d.pending:open.schedule.pending;return <>
      <p className="la-plan">Closes it with the whole pending {rupees(amount)}{act.mode==='Salary deduction'?` in the salary of ${monthText(act.month)}`:', recorded now as received'}{after?` (after the ${rupees(open.d.sheet)} in the ${monthText(salaryMonth)} salary sheet)`:''}. The later instalments are dropped.</p>
      {actionRow('Foreclose loan',act.mode!=='Salary deduction'&&act.ref.trim().length<2,()=>void run({action:'foreclose',month:act.month,mode:act.mode,ref:act.ref},`Foreclosure of ${rupees(amount)} set for ${monthText(act.month)}.`))}</>;})()}
    </div>}
    {panel==='undo'&&<div className="la-action" role="group" aria-label="Cancel foreclosure"><h3>Cancel foreclosure</h3>
     <label className="la-field">Why<input maxLength={500} value={act.reason} placeholder="Reason for cancelling the foreclosure" onChange={setA('reason')}/></label>
     {actionRow('Cancel foreclosure',act.reason.trim().length<5,()=>void run({action:'undoForeclose',reason:act.reason},'Foreclosure cancelled; the EMI schedule applies again.'))}
    </div>}
    {panel==='recover'&&<div className="la-action" role="group" aria-label="Record recovery"><h3>Record recovery</h3>
     <div className="la-form">
      <label>For month<input type="month" value={act.month} onChange={setA('month')}/></label>
      <label>Amount (₹)<input type="number" min={0.01} step={0.01} value={act.amount} onChange={setA('amount')}/></label>
      <label>Recovered by<select value={act.mode} onChange={setA('mode')}>{['Cash','Bank transfer','Salary outside HR Pulse'].map(m=><option key={m}>{m}</option>)}</select></label>
      <label>Receipt no. / UTR<input maxLength={100} value={act.ref} onChange={setA('ref')}/></label>
      <label className="la-wide">Note<input maxLength={200} value={act.note} placeholder="Part payment" onChange={setA('note')}/></label>
     </div>
     <p className="la-plan">Only for money taken outside the salary. Pulse-II salary and HR Pulse payroll record their own deductions when the salary is approved or finalized.</p>
     {actionRow('Save recovery',!(Number(act.amount)>0),()=>void run({action:'recover',month:act.month,amount:Number(act.amount),mode:act.mode,ref:act.ref,note:act.note},`Recovery of ${rupees(Number(act.amount))} recorded for ${monthText(act.month)}.`))}
    </div>}
    {panel==='cancel'&&<div className="la-action" role="group" aria-label="Cancel entry"><h3>Cancel entry</h3>
     <label className="la-field">Why<input maxLength={500} value={act.reason} placeholder="Reason for cancelling" onChange={setA('reason')}/></label>
     {actionRow('Confirm cancel',act.reason.trim().length<5,()=>void run({action:'cancel',reason:act.reason},'Entry cancelled. It stays under Show cancelled.'),true)}</div>}
    {panel==='delete'&&<div className="la-action" role="group" aria-label="Delete entry"><h3>Delete entry</h3>
     <p className="la-warn">This removes the line from HR Pulse for good; it will not be under Show cancelled. Only the audit keeps a copy.</p>
     <label className="la-field">Why<input maxLength={500} value={act.reason} placeholder="Reason for deleting" onChange={setA('reason')}/></label>
     {actionRow('Delete permanently',act.reason.trim().length<5,()=>void deleteLine(open,act.reason),true)}
    </div>}

    <h3>Details</h3>
    <dl className="la-dl">
     <dt>Sanction date</dt><dd>{dmy(open.sanctionDate)}</dd><dt>Issue date</dt><dd>{dmy(open.issueDate)}</dd>
     <dt>First deduction</dt><dd>{monthText(open.startMonth)}</dd>
     <dt>Recovery plan</dt><dd>{isSplit(open)?(open.firstPart<open.amount?`2 months: ${monthText(open.startMonth)} ${rupees(open.firstPart)}, ${monthText(addMonth(open.startMonth,1))} ${rupees(round(open.amount-open.firstPart))}`:`whole in ${monthText(open.startMonth)}`):`EMI ${dash(open.d.emiNow)}${open.d.next?` · next ${monthText(open.d.next.month)}`:''}`}</dd>
     <dt>Months recovered</dt><dd>{open.schedule.lines.filter(l=>l.status==='Recovered').length}{open.d.missed>0&&<span className="la-bad"> · {open.d.missed} not recovered</span>}</dd>
     {open.remarks&&<><dt>Remarks</dt><dd>{open.remarks}</dd></>}
     <dt>Entered by</dt><dd>{open.addedBy} · {when(open.addedAt)}</dd>
     {(()=>{const others=rows.filter(r=>r.employeeId===open.employeeId&&r.id!==open.id);return others.length>0&&<><dt>Other lines</dt><dd>{others.map(o=>
      <button key={o.id} type="button" className="la-link" onClick={()=>openCard(o.id)}>{o.type} {rupees(o.amount)} ({o.d.status})</button>)}</dd></>;})()}
     {open.foreclosure&&<><dt>Foreclosure</dt><dd>{rupees(open.foreclosure.amount)} in {monthText(open.foreclosure.month)} by {open.foreclosure.mode.toLowerCase()}{open.foreclosure.ref?` (${open.foreclosure.ref})`:''} · {open.foreclosure.by}</dd></>}
     {open.cancelledAt&&<><dt>Cancelled</dt><dd>{open.cancelledBy}, {when(open.cancelledAt)}: {open.cancelReason}</dd></>}
    </dl>
    {!open.cancelledAt&&<><h3>Month by month</h3>
     <div className="la-scroll la-scroll-free" role="region" aria-label="Instalment schedule"><table className="la-table" data-smart-print="off">
      <thead><tr><th scope="col">#</th><th scope="col">Month</th><th scope="col" className="la-n">Amount</th><th scope="col" className="la-n">Balance after</th><th scope="col">Status</th><th scope="col">By</th></tr></thead>
      <tbody>{scheduleShown(open,salaryMonth).map((line,i)=>
       <tr key={line.month+line.status}><td>{i+1}</td><td>{monthText(line.month)}</td><td className="la-n">{dash(line.amount)}</td><td className="la-n">{rupees(line.balance)}</td>
        <td><Pill>{line.shown}</Pill></td><td><small>{line.by}</small></td></tr>)}</tbody>
     </table></div></>}
    <h3>Recoveries</h3>
    {open.recoveries.length?<div className="la-scroll la-scroll-free" role="region" aria-label="Recoveries"><table className="la-table" data-smart-print="off">
     <thead><tr>{['For month','Amount','By','Receipt / ref','Recorded',''].map(h=><th key={h||'act'} scope="col" className={h==='Amount'?'la-n':''}>{h}</th>)}</tr></thead>
     <tbody>{[...open.recoveries].sort((a,b)=>a.month.localeCompare(b.month)||String(a.addedAt).localeCompare(String(b.addedAt))).map(r=><tr key={r.id} className={r.removedAt?'la-cancelled':''}>
      <td>{monthText(r.month)}</td><td className="la-n">{rupees(r.amount)}</td><td>{r.source}{r.note&&<><br/><small>{r.note}</small></>}</td><td><small>{r.ref||'—'}</small></td>
      <td><small>{r.addedBy}, {when(r.addedAt)}{r.removedAt&&<><br/>Removed by {r.removedBy}: {r.removeReason}</>}</small></td>
      <td>{r.removedAt?'Removed':lockedRecovery(r)?'—':<RemoveRecovery busy={busy} onRemove={reason=>void run({action:'removeRecovery',recoveryId:r.id,reason},'Recovery removed.')}/>}</td></tr>)}</tbody>
    </table></div>:<p className="la-mut">Nothing recovered yet.</p>}
    <h3>History</h3>
    <ul className="la-hist">
     <li><small>{dmy(open.sanctionDate)}</small> · <b>Sanctioned</b> {rupees(open.amount)} · issued {dmy(open.issueDate)} at {open.site}</li>
     {open.plan.slice(1).map((p,i)=><li key={i+p.from}><small>{dmy(indiaDay(p.at))}</small> · <b>{p.reason.startsWith('Edited')?'Edited':'EMI changed'}</b> {rupees(p.emi)} from {monthText(p.from)} · {p.reason} · {p.by}</li>)}
     {open.foreclosure&&<li><small>{dmy(indiaDay(open.foreclosure.at))}</small> · <b>Foreclosure</b> {rupees(open.foreclosure.amount)} in {monthText(open.foreclosure.month)} · {open.foreclosure.by}</li>}
     {(open.approval?.trail||[]).map((t,i)=><li key={'a'+i}><small>{dmy(indiaDay(t.at))}</small> · <b>{t.action}</b> {STEP_NAMES[t.step]&&t.action!=='Edited and sent again'?`(${STEP_NAMES[t.step]})`:''} · {t.by}{t.remark?' · '+t.remark:''}</li>)}
     {open.cancelledAt&&<li><small>{dmy(indiaDay(open.cancelledAt))}</small> · <b>Cancelled</b> · {open.cancelReason}</li>}
    </ul>
   </div>
  </div>}
 </section>;
}

function RemoveRecovery({busy,onRemove}:{busy:boolean;onRemove:(reason:string)=>void}){
 const[asking,setAsking]=useState(false),[reason,setReason]=useState('');
 if(!asking) return <button type="button" className="la-btn la-sm la-danger" disabled={busy} onClick={()=>setAsking(true)}>Remove</button>;
 return <span className="la-row"><input aria-label="Why the recovery is removed" maxLength={500} value={reason} placeholder="Why" onChange={e=>setReason(e.target.value)}/>
  <button type="button" className="la-btn la-sm la-danger" disabled={busy||reason.trim().length<5} onClick={()=>onRemove(reason)}>Remove</button><button type="button" className="la-btn la-sm" onClick={()=>setAsking(false)}>Keep</button></span>;
}

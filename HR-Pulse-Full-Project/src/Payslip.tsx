import {hrAsset} from './hr-paths';
import {qrMatrix,qrPath} from './qr';
import {amount,monthName,rupeesInWords,showCode,slipQrText} from '../server/payslip-text.mjs';

type Amounts=Record<string,number>;
export type AttendanceDay={date:string;code:string;ph?:'worked'|'paid'|'notPaid';phBy?:string};
/** phRule: the Non-HPC public holiday rule (server/payroll.mjs attendanceDays). */
export type Attendance={days:AttendanceDay[];counts:Record<string,number>;paidDays:number;locked:number;phPaid?:boolean;phRule?:{worked:number;paid:number;notPaid:number}};
export type Statutory={uan:string;pfNo:string;esicNo:string;pan:string;bank:string;account:string;ifsc:string;joiningDate:string};
export type EmployerCost={pf:number;esic:number;gratuity:number;ctc:number};
export type YearToDate={from:string;to:string;months:number;gross:number;net:number;pf:number;esic:number;pt:number;tds:number};
export type PayslipData={paidDays:number;days:number;earnings:Amounts;deductions:Amounts;gross:number;withheld:number;net:number;month:string;
  employee:{name:string;code:string;site?:string;designation?:string;department?:string};rates?:Amounts;hours?:number;attendance?:Attendance|null;issuedAt?:string;
  sheet?:{calcNo:string;scheme:string;stage:string;approved:boolean};
  statutory?:Statutory;employer?:EmployerCost;ytd?:YearToDate;ref?:string;verifyCode?:string;signature?:string;paidTraining?:PaidTraining|null;salaryHeads?:SalaryHeads|null;lpc?:Lpc};
/** LPC (owner, 6 Dec 2026): Basic is the EARNED BASIC (LPC days × wage rate), the rest Performance incentive. */
export type Lpc={rate:number;skill:string;rateFrom?:string;earned:number;unitDays:number|null;lpcDays:number;basic:number;incentive:number;epf:number;pfFixed:boolean};
/** Salary Head Master heads the slip was paid by (BASIC is earnings.basic, the others head_<CODE>). */
export type SalaryHeads={skill?:string;rule:string;lines:{code:string;name:string;type:'Earning'|'Deduction'|'Reference';per:'day'|'month';value:number}[]};
/** The fixed lines of a slip, then its Salary Head Master lines (head_<CODE>) by their names. */
export function slipLines(list:[string,string][],amounts:Amounts,heads?:SalaryHeads|null):[string,string][]{
  const named=(k:string)=>heads?.lines.find(l=>'head_'+l.code===k)?.name||k.slice(5);
  // OT is not calculated for now (owner, 2 Dec 2026): a slip finalized before it carries overtime 0, which is not shown.
  // A slip that paid OT keeps the line, so its earnings still add up to the gross.
  return [...list.filter(([k])=>k in amounts&&(k!=='overtime'||amounts[k]>0)),...Object.keys(amounts).filter(k=>k.startsWith('head_')).map(k=>[k,named(k)] as [string,string])];
}
/** The month's paid trainings (Paid Training Master), as the server counted them. */
export type PaidTraining={amount:number;days:number;lines:{id:string;type:string;from:string;to:string;days:number;rate:number;amount:number}[]};

/** What a phone shows when the payslip's QR is scanned (shared with the PDF). */
export const qrText=(slip:PayslipData)=>slipQrText(slip);
function SlipQr({slip}:{slip:PayslipData}){
  const {modules}=qrMatrix(qrText(slip)),view=modules.length+8;
  return <svg className="slip-qr" viewBox={`0 0 ${view} ${view}`} role="img" aria-label={'Verification QR for '+slip.ref} shapeRendering="crispEdges">
    <rect width={view} height={view} fill="#fff"/><path d={qrPath(modules)} fill="#3b1f6b"/></svg>;
}

const EARN:[string,string][]=[['basic','Basic'],['performanceIncentive','Performance incentive'],['hra','HRA'],['fixedAllowance','Other fixed'],['allowance','Additional'],['overtime','Overtime'],['bonus','Bonus'],['incentive','Incentive'],['paidTraining','Paid training'],['incrementArrear','Increment arrear'],['otherAllowance','B-Other allowance'],['otherIncome','Other income'],['arrear','Arrear'],['exGratia','Ex-gratia']];
const DEDUCT:[string,string][]=[['pf','Employee PF'],['esic','Employee ESIC'],['pt','Professional tax'],['tds','TDS'],['deduction','Other deduction'],['salaryAdvance','Salary advance'],['loanRecovery','Loan / advance recovery'],['mess','Food (mess)']];
/** Final Report codes: the tone of each day box and the legend. */
const TONE:Record<string,string>={P:'p','P*':'p',HD:'hd',PL:'leave',L:'a',CO:'leave',C:'p',HC:'hd',OD:'leave',VTC:'off',PH:'off',WO:'off',A:'a',MP:'a'};
const LEGEND:[string,string,string][]=[['present','p','P present'],['half','hd','HD half day'],['leave','leave','PL / CO paid leave'],['unpaidLeave','a','L leave not paid'],['vtc','off','VTC training (not paid)'],['ph','off','PH holiday'],['wo','off','WO weekly off'],['absent','a','A absent'],['check','check','DO / HM to check'],['notLocked','none','Not locked']];

export {monthName,rupeesInWords,showCode};
const rupees=(n:number)=>n.toLocaleString('en-IN',{maximumFractionDigits:0});
const MONTHS=['January','February','March','April','May','June','July','August','September','October','November','December'];

export function AttendanceStrip({attendance}:{attendance:Attendance}){
  const legend=LEGEND.filter(([key])=>attendance.counts[key]);
  const half=Math.ceil(attendance.days.length/2);
  return <div className="slip-attendance">
    <div className="slip-label">Attendance · हाज़िरी (from the Final Report)</div>
    <div className="slip-days" style={{gridTemplateColumns:`repeat(${half},minmax(0,1fr))`}} role="list" aria-label="Day-wise attendance">
      {attendance.days.map(d=><div key={d.date} role="listitem" className={'slip-day '+(d.code?TONE[d.code]||'check':'none')} title={d.date+': '+(d.code||'not locked')}>
        {Number(d.date.slice(8))}<br/>{d.code||'–'}</div>)}
    </div>
    <div className="slip-legend">{legend.map(([key,tone,label])=><span key={key}><i className={'slip-day '+tone}/>{label} {attendance.counts[key]}</span>)}</div>
    {attendance.counts.notLocked>0&&<p className="slip-note">{attendance.counts.notLocked} day{attendance.counts.notLocked>1?'s were':' was'} not locked in the Final Report when this payslip was issued.</p>}
  </div>;
}

const short=(month:string)=>MONTHS[Number(month.slice(5))-1].slice(0,3)+' '+month.slice(0,4);
const dmy=(date:string)=>/^\d{4}-\d{2}-\d{2}$/.test(date)?date.slice(8)+'-'+date.slice(5,7)+'-'+date.slice(0,4):date;
const or=(value:string|undefined,empty='—')=>value||empty;

function Rows({rows,total}:{rows:[string,number][];total:[string,number]}){
  return <table><tbody>{rows.map(([label,value])=><tr key={label}><td>{label}</td><td>{amount(value)}</td></tr>)}</tbody>
    <tfoot><tr><td>{total[0]}</td><td>{amount(total[1])}</td></tr></tfoot></table>;
}

export default function Payslip({slip}:{slip:PayslipData}){
  const e=slip.employee,rates=slip.rates||{},att=slip.attendance,st=slip.statutory,er=slip.employer,ytd=slip.ytd;
  const absent=att?att.days.filter(d=>d.code==='A'||d.code==='MP').map(d=>Number(d.date.slice(8))):[];
  const lpc=slip.lpc;
  const earn=slipLines(EARN,slip.earnings,slip.salaryHeads).map(([k,l]):[string,string]=>[k,lpc&&k==='basic'?'Earned basic (LPC)':l]),deduct=slipLines(DEDUCT,slip.deductions,slip.salaryHeads);
  const takeHome=slip.gross?Math.round(slip.net/slip.gross*100):0;
  const ref=slip.ref||'PSL/'+slip.month+'/'+e.code;
  return <article className="payslip" aria-label={'Payslip '+e.code+' '+slip.month}>
    <header className="slip-head">
      <div className="slip-brand"><img className="slip-mark" src={hrAsset('employee-letter-logo-mark.png')} alt=""/>
        <div><img className="slip-word" src={hrAsset('employee-letter-logo-word.png')} alt="Caliber"/><strong>Caliber Mining &amp; Logistics Ltd.</strong></div></div>
      <div className="slip-title"><strong>Payslip · वेतन पर्ची</strong><small>{monthName(slip.month)}</small></div>
    </header>
    <div className="slip-band" aria-hidden="true"/>
    <section className="slip-sec slip-kv">
      <div><span className="slip-label">Employee</span>{e.name}<small>{e.code}</small></div>
      <div><span className="slip-label">Designation</span>{or(e.designation)}<small>{[e.department,e.site].filter(Boolean).join(' · ')}</small></div>
      <div><span className="slip-label">Date of joining</span>{st?or(dmy(st.joiningDate)):'—'}<small>Pay period {monthName(slip.month)}</small></div>
      {st&&<>
        <div><span className="slip-label">UAN / PF No.</span>{or(st.uan)}<small>{or(st.pfNo,'PF No. not recorded')}</small></div>
        <div><span className="slip-label">PAN / ESIC No.</span>{or(st.pan)}<small>{or(st.esicNo,'ESIC No. not recorded')}</small></div>
        <div><span className="slip-label">Bank</span>{[st.bank,st.account].filter(Boolean).join(' · ')||'—'}<small>{st.ifsc?'IFSC '+st.ifsc:''}</small></div>
      </>}
    </section>
    <section className="slip-sec">
      <div className="slip-chips">
        <div><span className="slip-label">Month days</span><b>{slip.days}</b></div>
        <div><span className="slip-label">Paid days</span><b>{slip.paidDays}</b></div>
        <div><span className="slip-label">LOP</span><b className={slip.days-slip.paidDays>0?'slip-bad':''}>{Math.max(0,slip.days-slip.paidDays)}</b></div>
        <div><span className="slip-label">PH / WO</span><b>{att?att.counts.ph+att.counts.wo:'—'}</b></div>
        {/* OT is not calculated for now: a slip without OT hours shows no OT box. */}
        {slip.hours?<div><span className="slip-label">OT hours</span><b>{slip.hours}</b></div>:null}
      </div>
      {att&&<AttendanceStrip attendance={att}/>}
      {att&&absent.length>0&&<p className="slip-note slip-bad">Absent on {absent.join(', ')} {monthName(slip.month)}.</p>}
    </section>
    <section className="slip-sec slip-cols">
      <table><thead><tr><th>Earnings · आय</th><th>Rate</th><th>Earned</th></tr></thead>
        <tbody>{earn.map(([k,label])=><tr key={k}><td>{label}</td><td className="slip-muted">{lpc&&k==='basic'?lpc.lpcDays+' d × '+rupees(lpc.rate):lpc&&k==='performanceIncentive'?'—':k in rates?rupees(rates[k]):k==='overtime'&&slip.hours?slip.hours+' h':k==='paidTraining'&&slip.paidTraining?.days?slip.paidTraining.days+' d':'—'}</td><td>{amount(slip.earnings[k])}</td></tr>)}</tbody>
        <tfoot><tr><td>Gross</td><td/><td>{amount(slip.gross)}</td></tr></tfoot></table>
      <table><thead><tr><th>Deductions · कटौती</th><th>Amount</th></tr></thead>
        <tbody>{deduct.map(([k,label])=><tr key={k}><td>{label}</td><td>{amount(slip.deductions[k])}</td></tr>)}</tbody>
        <tfoot><tr><td>Total</td><td>{amount(slip.withheld)}</td></tr></tfoot></table>
    </section>
    <section className="slip-sec slip-net">
      <div><span>Net pay · शुद्ध वेतन</span><strong>₹{amount(slip.net)}</strong><small>{rupeesInWords(slip.net)}</small></div>
      <div className="slip-bar" aria-label={'Take home '+takeHome+'% of gross'}><i style={{width:takeHome+'%'}}/></div>
      <small>Take home {takeHome}% of gross</small>
    </section>
    {(er||ytd)&&<section className="slip-sec slip-extra">
      {er&&<div><span className="slip-label">Employer cost (CTC)</span>
        <Rows rows={[['Gross',slip.gross],['Employer PF',er.pf],...(er.esic?[['Employer ESIC 3.25%',er.esic] as [string,number]]:[]),['Gratuity 4.81%',er.gratuity]]} total={['Monthly CTC',er.ctc]}/></div>}
      {ytd&&<div><span className="slip-label">Year to date · {short(ytd.from)} – {short(ytd.to)}</span>
        <Rows rows={[['Gross',ytd.gross],['PF',ytd.pf],...(ytd.esic?[['ESIC',ytd.esic] as [string,number]]:[]),['Professional tax',ytd.pt],['TDS',ytd.tds]]} total={['Net pay',ytd.net]}/>
        {ytd.months>0&&<p className="slip-note">{ytd.months} finalized month{ytd.months>1?'s':''} of the financial year.</p>}</div>}
    </section>}
    <footer className="slip-sec slip-foot">
      <div>{slip.sheet&&!slip.sheet.approved&&<><strong className="slip-bad">Provisional: the salary sheet is not approved by the Directors yet, so these figures can change.</strong><br/></>}
        {slip.sheet&&<>From salary sheet {slip.sheet.calcNo} of Salary Processing ({slip.sheet.stage}).<br/></>}
        Computer-generated payslip; no signature required.<br/>Ref {ref}{slip.issuedAt?' · Issued '+new Date(slip.issuedAt).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'}):''}
        {slip.verifyCode&&<><br/>Verification code <b>{showCode(slip.verifyCode)}</b>. Scan the QR; Caliber HR confirms it under Payroll › Verify a payslip.</>}
        {slip.signature&&<><br/><span className="slip-signed">Digitally signed by Caliber HR (HR Pulse) · signature {slip.signature.slice(0,16).toUpperCase()}</span></>}</div>
      {slip.verifyCode&&slip.ref&&<div className="slip-qr-box"><SlipQr slip={slip}/><small>Scan to verify</small></div>}
    </footer>
  </article>;
}

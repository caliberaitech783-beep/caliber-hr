import {hrAsset} from './hr-paths';
import {qrMatrix,qrPath} from './qr';

type Amounts=Record<string,number>;
export type AttendanceDay={date:string;code:string};
export type Attendance={days:AttendanceDay[];counts:Record<string,number>;paidDays:number;locked:number};
export type Statutory={uan:string;pfNo:string;esicNo:string;pan:string;bank:string;account:string;ifsc:string;joiningDate:string};
export type EmployerCost={pf:number;esic:number;gratuity:number;ctc:number};
export type YearToDate={from:string;to:string;months:number;gross:number;net:number;pf:number;esic:number;pt:number;tds:number};
export type PayslipData={paidDays:number;days:number;earnings:Amounts;deductions:Amounts;gross:number;withheld:number;net:number;month:string;
  employee:{name:string;code:string;site?:string;designation?:string;department?:string};rates?:Amounts;hours?:number;attendance?:Attendance|null;issuedAt?:string;
  statutory?:Statutory;employer?:EmployerCost;ytd?:YearToDate;ref?:string;verifyCode?:string};

/** 10 characters as two groups of five: 7KQ2M-9XD4P. */
export const showCode=(code:string)=>code.slice(0,5)+'-'+code.slice(5);
/** What a phone shows when the payslip's QR is scanned: plain text, so no website is needed to read it. */
export function qrText(slip:PayslipData){
  return ['Caliber Mining & Logistics Ltd. payslip','Ref '+slip.ref,slip.employee.code+' · '+slip.employee.name,
    monthName(slip.month)+' · Net pay ₹'+amount(slip.net),'Code '+showCode(slip.verifyCode||''),'Verify: Caliber HR › Payroll › Verify a payslip'].join('\n');
}
function SlipQr({slip}:{slip:PayslipData}){
  const {modules}=qrMatrix(qrText(slip)),view=modules.length+8;
  return <svg className="slip-qr" viewBox={`0 0 ${view} ${view}`} role="img" aria-label={'Verification QR for '+slip.ref} shapeRendering="crispEdges">
    <rect width={view} height={view} fill="#fff"/><path d={qrPath(modules)} fill="#3b1f6b"/></svg>;
}

const EARN:[string,string][]=[['basic','Basic'],['hra','HRA'],['fixedAllowance','Other fixed'],['allowance','Additional'],['overtime','Overtime'],['bonus','Bonus'],['incentive','Incentive']];
const DEDUCT:[string,string][]=[['pf','Employee PF'],['esic','Employee ESIC'],['pt','Professional tax'],['tds','TDS'],['deduction','Other deduction']];
/** Final Report codes: the tone of each day box and the legend. */
const TONE:Record<string,string>={P:'p','P*':'p',HD:'hd',L:'leave',CO:'leave',OD:'leave',PH:'off',WO:'off',A:'a',MP:'a'};
const LEGEND:[string,string,string][]=[['present','p','P present'],['half','hd','HD half day'],['leave','leave','L / CO / OD'],['ph','off','PH holiday'],['wo','off','WO weekly off'],['absent','a','A absent'],['check','check','DO / HM to check'],['notLocked','none','Not locked']];

const amount=(n:number)=>n.toLocaleString('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2});
const rupees=(n:number)=>n.toLocaleString('en-IN',{maximumFractionDigits:0});
const MONTHS=['January','February','March','April','May','June','July','August','September','October','November','December'];
export const monthName=(month:string)=>MONTHS[Number(month.slice(5))-1]+' '+month.slice(0,4);

const ONES=['','one','two','three','four','five','six','seven','eight','nine','ten','eleven','twelve','thirteen','fourteen','fifteen','sixteen','seventeen','eighteen','nineteen'];
const TENS=['','','twenty','thirty','forty','fifty','sixty','seventy','eighty','ninety'];
const two=(n:number)=>n<20?ONES[n]:TENS[Math.floor(n/10)]+(n%10?'-'+ONES[n%10]:'');
const three=(n:number)=>[n>=100?ONES[Math.floor(n/100)]+' hundred':'',n%100?two(n%100):''].filter(Boolean).join(' ');
/** Indian numbering: crore, lakh, thousand. "Rupees twenty-two thousand two hundred twenty only". */
export function rupeesInWords(value:number){
  const whole=Math.floor(value),paise=Math.round((value-whole)*100);
  const parts:[number,string][]=[[Math.floor(whole/10000000),'crore'],[Math.floor(whole/100000)%100,'lakh'],[Math.floor(whole/1000)%100,'thousand']];
  const words=[...parts.filter(([n])=>n).map(([n,unit])=>(n>=100?three(n):two(n))+' '+unit),three(whole%1000)].filter(Boolean).join(' ')||'zero';
  const text='Rupees '+words+(paise?' and '+two(paise)+' paise':'')+' only';
  return text;
}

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
  const earn=EARN.filter(([k])=>k in slip.earnings),deduct=DEDUCT.filter(([k])=>k in slip.deductions);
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
        <div><span className="slip-label">OT hours</span><b>{slip.hours??'—'}</b></div>
      </div>
      {att&&<AttendanceStrip attendance={att}/>}
      {att&&absent.length>0&&<p className="slip-note slip-bad">Absent on {absent.join(', ')} {monthName(slip.month)}.</p>}
    </section>
    <section className="slip-sec slip-cols">
      <table><thead><tr><th>Earnings · आय</th><th>Rate</th><th>Earned</th></tr></thead>
        <tbody>{earn.map(([k,label])=><tr key={k}><td>{label}</td><td className="slip-muted">{k in rates?rupees(rates[k]):k==='overtime'&&slip.hours?slip.hours+' h':'—'}</td><td>{amount(slip.earnings[k])}</td></tr>)}</tbody>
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
      <div>Computer-generated payslip; no signature required.<br/>Ref {ref}{slip.issuedAt?' · Issued '+new Date(slip.issuedAt).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'}):''}
        {slip.verifyCode&&<><br/>Verification code <b>{showCode(slip.verifyCode)}</b>. Scan the QR; Caliber HR confirms it under Payroll › Verify a payslip.</>}</div>
      {slip.verifyCode&&slip.ref&&<div className="slip-qr-box"><SlipQr slip={slip}/><small>Scan to verify</small></div>}
    </footer>
  </article>;
}

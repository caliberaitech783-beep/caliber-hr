import {hrAsset} from './hr-paths';

/* Payslip preview in Finalize payslips (owner, 29 Nov 2026): one employee's payslip as it will be finalized, with the
   deductions typed in the table, laid out like the payslip PDF (logo, company name and address, designation, bank,
   amounts). Nothing is saved. The company lines are PAYSLIP_LETTERHEAD of server/payroll.mjs: change both together. */
export const PAYSLIP_COMPANY=['Caliber Mining and Logistics Ltd',
 'Regd. Office: MIDC Chandrapur Industrial Area, Plot No B-38 B-46, Chichala Village, MIDC (P), Chandrapur, Maharashtra, India 442 406',
 'Corp. Office: 1101, Naniks Ashtavinayak Park Avenue, Near Nagpur Urban, Nagpur Municipal Corp., Nagpur, Maharashtra 440 001',
 'CIN No.: L74999MH2014PLC255811'];
const LABELS:Record<string,string>={basic:'Basic salary',hra:'House rent allowance',fixedAllowance:'Other fixed allowance',allowance:'Additional allowance',overtime:'Overtime pay',
 bonus:'Bonus',incentive:'Incentive',deduction:'Other deduction',pf:'Employee PF',esic:'Employee ESIC',pt:'Professional tax',tds:'TDS'};
const rupees=(n:number)=>'Rs. '+n.toLocaleString('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2});
export type PreviewSlip={name:string;code:string;site:string;month:string;structureMonth:string;designation:string;
 bank:{name?:string;accountNo?:string;ifsc?:string;branch?:string};paidDays:number;days:number;earnings:Record<string,number>;deductions:Record<string,number|null>;gross:number};

export default function PayslipPreview({slip,onClose}:{slip:PreviewSlip;onClose:()=>void}){
 const missing=Object.values(slip.deductions).some(v=>v===null);
 const withheld=Object.values(slip.deductions).reduce<number>((t,v)=>t+(v||0),0),net=slip.gross-withheld;
 const row=(label:string,value:string,strong=false)=><tr key={label}><th scope="row">{strong?<b>{label}</b>:label}</th><td>{strong?<b>{value}</b>:value}</td></tr>;
 const section=(label:string)=><tr key={label} className="payslip-preview-section"><th scope="row" colSpan={2}>{label}</th></tr>;
 const bank=slip.bank;
 return <section className="payslip-preview" role="dialog" aria-label={`Payslip preview of ${slip.name}`}>
  <p className="roster-warn" role="note">Preview: not finalized. {missing?'Some deductions are still empty and show as Rs. 0.00.':'These are the amounts that Finalize will save.'}</p>
  <header className="payslip-preview-head">
   <div><h4>Caliber HR - Payslip</h4><p>{slip.name} - {slip.code}</p><p>Month: {slip.month} - Site: {slip.site} - Salary structure from {slip.structureMonth}</p></div>
   <div className="payslip-preview-company"><div><img src={hrAsset('employee-letter-logo-mark.png')} alt="" height={36}/><img src={hrAsset('employee-letter-logo-word.png')} alt="Caliber" height={30}/></div>
    {PAYSLIP_COMPANY.map((line,i)=><p key={line}>{i===0?<b>{line}</b>:line}</p>)}</div>
  </header>
  <div className="table-scroll"><table aria-label="Payslip preview"><tbody>
   {row('Designation',slip.designation||'-')}
   {row('Bank',[bank.name,bank.branch].filter(Boolean).join(' - ')||'-')}
   {row('Account no',bank.accountNo||'-')}
   {row('IFSC',bank.ifsc||'-')}
   {row('Paid days',`${slip.paidDays} / ${slip.days}`)}
   {section('Earnings')}
   {Object.entries(slip.earnings).map(([k,v])=>row(LABELS[k]||k,rupees(v)))}
   {row('Gross pay',rupees(slip.gross),true)}
   {section('Deductions')}
   {Object.entries(slip.deductions).map(([k,v])=>row(LABELS[k]||k,v===null?'-':rupees(v)))}
   {row('Total deductions',rupees(withheld),true)}
   {row('Net pay',rupees(net),true)}
  </tbody></table></div>
  <div className="form-actions"><button type="button" onClick={onClose}>Close preview</button></div>
 </section>;
}

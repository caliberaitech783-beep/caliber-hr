/* Loan and Advances › Import from Excel (owner, 1 Dec 2026: "add import from excel for old loan entries"; the same day, his
 * LOAN REPORT workbook: Emp ID, Loan Sanction Date, Loan Type Name, No Of Installment, AMOUNT PER MONTH, DEDUCTION START
 * DATE and one column per month with what was deducted).
 * Reads the template's headings and the old HTML tracker's "Copy as CSV" headings (Emp/Ref, Instalment, Total
 * instalments, Deducted amount, Instalments deducted, Next due). The server (server/loans-import.mjs) checks every line. */

export type LoanSheetLine={line:number;employeeId:string;employeeName:string;type:string;purpose:string;sanctionDate:string;issueDate:string;amount:string;
 instalments:string;emi:string;startMonth:string;firstPart:string;recovered:string;instalmentsRecovered:string;nextDue:string;remarks:string;sheetStatus:string;
 /** The loan report's month-wise deductions ({"2026-05":"5000"}); only on a sheet with month columns. */
 months?:Record<string,string>};

/** The template's headings: the ones Import from Excel reads. */
export const LOAN_TEMPLATE_HEADINGS=['Employee ID','Employee name','Type','Purpose','Sanction date','Issue date','Amount','No. of instalments','Instalment / EMI',
 'First deduction month','Salary advance first month part','Already recovered','Remarks'];

const MONTH_NAMES=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
/** 2026-11 → Nov 2026; anything else → —. */
export const monthText=(ym:string)=>/^\d{4}-\d{2}$/.test(ym||'')?`${MONTH_NAMES[Number(ym.slice(5))-1]} ${ym.slice(0,4)}`:'—';
const fold=(value:unknown)=>String(value??'').toLowerCase().replace(/[^a-z0-9]/g,'');
type TextKey=Exclude<keyof LoanSheetLine,'line'|'months'>;
const HEADINGS:Record<string,TextKey>={
 employeeid:'employeeId',empid:'employeeId',employeecode:'employeeId',empcode:'employeeId',empref:'employeeId',employeeidreference:'employeeId',employeeno:'employeeId',
 employeename:'employeeName',name:'employeeName',
 type:'type',loantype:'type',loantypename:'type',
 purpose:'purpose',
 sanctiondate:'sanctionDate',loansanctiondate:'sanctionDate',
 issuedate:'issueDate',issuedisbursementdate:'issueDate',disbursementdate:'issueDate',
 amount:'amount',sanctionedamount:'amount',loanamount:'amount',loansanctionamount:'amount',
 noofinstalments:'instalments',totalinstalments:'instalments',instalments:'instalments',noofinstallment:'instalments',noofinstallments:'instalments',installments:'instalments',
 instalmentemi:'emi',instalment:'emi',emi:'emi',instalmentamount:'emi',amountpermonth:'emi',installmentamount:'emi',
 firstdeductionmonth:'startMonth',startmonth:'startMonth',deductionstartdate:'startMonth',
 salaryadvancefirstmonthpart:'firstPart',firstmonthpart:'firstPart',
 alreadyrecovered:'recovered',deductedamount:'recovered',recovered:'recovered',deducted:'recovered',
 instalmentsdeducted:'instalmentsRecovered',
 nextdue:'nextDue',
 remarks:'remarks',
 status:'sheetStatus',
};
const MONTHS=['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'];
/** A month column heading of the loan report: a date cell (2025-01-01) or "Jan-25" / "Jan 2025". '' for any other heading. */
export function monthHeading(cell:unknown):string{
 const raw=String(cell??'').trim();
 let match=raw.match(/^(\d{4})-(\d{2})-\d{2}$/);
 if(match)return `${match[1]}-${match[2]}`;
 match=raw.match(/^([A-Za-z]{3,9})[-\s']?(\d{2}|\d{4})$/);
 const month=match?MONTHS.indexOf(match[1].slice(0,3).toLowerCase()):-1;
 return match&&month>=0?`${match[2].length===2?'20'+match[2]:match[2]}-${String(month+1).padStart(2,'0')}`:'';
}

/** The lines of a sheet (rows of cell text). Headings are on the first row with an Employee ID (or Emp/Ref) heading. */
export function loanSheetLines(rows:unknown[][]):LoanSheetLine[]{
 const head=rows.findIndex(row=>row.some(cell=>HEADINGS[fold(cell)]==='employeeId'));
 if(head<0)throw new Error('The sheet has no Employee ID heading. Download the template for the headings.');
 const keys=rows[head].map(cell=>HEADINGS[fold(cell)]);
 const monthColumns=rows[head].map(cell=>monthHeading(cell));
 const report=monthColumns.some(Boolean);
 if(!keys.includes('amount'))throw new Error('The sheet has no Amount (or Loan Sanction Amount) heading. Download the template for the headings.');
 const lines:LoanSheetLine[]=[];
 rows.slice(head+1).forEach((row,offset)=>{
  if(!row.some(cell=>String(cell??'').trim()))return;
  // The loan report's TOTAL line has no Employee ID and no name.
  if(!keys.some((key,column)=>(key==='employeeId'||key==='employeeName')&&String(row[column]??'').trim()))return;
  const line:LoanSheetLine={line:head+offset+2,employeeId:'',employeeName:'',type:'',purpose:'',sanctionDate:'',issueDate:'',amount:'',instalments:'',emi:'',
   startMonth:'',firstPart:'',recovered:'',instalmentsRecovered:'',nextDue:'',remarks:'',sheetStatus:''};
  keys.forEach((key,column)=>{if(key&&!line[key])line[key]=String(row[column]??'').trim();});
  if(report){
   const months:Record<string,string>={};
   monthColumns.forEach((month,column)=>{const value=String(row[column]??'').trim();if(month&&value&&Number(value.replace(/[₹,\s]/g,''))!==0)months[month]=value;});
   line.months=months;
  }
  lines.push(line);
 });
 return lines;
}

/** Reads the first worksheet of an Excel file; date cells become 2026-12-01. */
export async function readLoanSheet(file:File):Promise<LoanSheetLine[]>{
 if(!/\.(xlsx?|csv)$/i.test(file.name))throw new Error('Choose an Excel file (.xlsx or .xls) or the tracker\'s CSV.');
 if(file.size>1_500_000)throw new Error('Choose a file smaller than 1.5 MB.');
 const {read,utils}=await import('xlsx');
 const workbook=/\.csv$/i.test(file.name)?read(await file.text(),{type:'string',raw:true}):read(new Uint8Array(await file.arrayBuffer()),{type:'array',cellDates:true});
 const sheet=workbook.Sheets[workbook.SheetNames[0]];
 if(!sheet)throw new Error('The file has no worksheet.');
 const rows=utils.sheet_to_json<unknown[]>(sheet,{header:1,raw:true,defval:''}).map(row=>row.map(cell=>cell instanceof Date?localDay(cell):cell));
 const lines=loanSheetLines(rows);
 if(!lines.length||lines.length>500)throw new Error('Choose a file with 1–500 loan lines.');
 return lines;
}
// A date cell is a day: read it in the browser's time zone, where the sheet was typed.
const localDay=(date:Date)=>{const d=new Date(date.getTime()+30000);return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;};

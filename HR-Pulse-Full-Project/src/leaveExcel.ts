/* Leave requests › Import approved leave (owner, 1 Dec 2026, "Leave Details Majri OB Nov-26.xlsx"). Reads the site's leave
 * sheet by its headings (SL. No, FORM A NO, EMPLOYEE ID, D.O.J, EMPLOYEE'S NAME, FATHER'S NAME, DESIGNATION, DEPARTMENT,
 * Leave From Date, to Date, Approved Leave) or the template's; other columns are ignored. The server places every line
 * (server/approved-leave-import.mjs). */

/** One leave line read from a sheet, as it is sent to the server. */
export type LeaveSheetLine={line:number;employeeId:string;employeeName:string;site:string;fromDate:string;toDate:string;days:string;reason:string;department:string;designation:string};

/** The template's headings: the ones Import approved leave reads. */
export const LEAVE_TEMPLATE_HEADINGS=['Employee ID','Employee name','Site','Leave From Date','To Date','Approved Leave','Reason','Department','Designation'];

const fold=(value:unknown)=>String(value??'').toLowerCase().replace(/[^a-z0-9]/g,'');
const HEADINGS:Record<string,keyof Omit<LeaveSheetLine,'line'>>={
  employeeid:'employeeId',empid:'employeeId',employeecode:'employeeId',empcode:'employeeId',employeeno:'employeeId',
  employeename:'employeeName',employeesname:'employeeName',name:'employeeName',
  site:'site',sitelocation:'site',
  leavefromdate:'fromDate',fromdate:'fromDate',from:'fromDate',leavefrom:'fromDate',
  todate:'toDate',to:'toDate',leavetodate:'toDate',leaveto:'toDate',
  approvedleave:'days',approvedleavedays:'days',days:'days',noofdays:'days',leavedays:'days',
  reason:'reason',remarks:'reason',remark:'reason',
  department:'department',designation:'designation',
};

/** The lines of a sheet (rows of cell values). Headings are found on the first row that has an Employee ID heading. */
export function leaveSheetLines(rows:unknown[][]):LeaveSheetLine[]{
  const head=rows.findIndex(row=>row.some(cell=>HEADINGS[fold(cell)]==='employeeId'));
  if(head<0)throw new Error('The sheet has no Employee ID heading. Download the template for the headings.');
  const keys=rows[head].map(cell=>HEADINGS[fold(cell)]);
  if(!keys.includes('fromDate'))throw new Error('The sheet has no Leave From Date heading. Download the template for the headings.');
  const lines:LeaveSheetLine[]=[];
  rows.slice(head+1).forEach((row,offset)=>{
    if(!row.some(cell=>String(cell??'').trim()))return;
    const line:LeaveSheetLine={line:head+offset+2,employeeId:'',employeeName:'',site:'',fromDate:'',toDate:'',days:'',reason:'',department:'',designation:''};
    keys.forEach((key,column)=>{if(key&&!line[key])line[key]=String(row[column]??'').trim();});
    lines.push(line);
  });
  return lines;
}

// A date cell is a day: read it in the browser's time zone, where the sheet was typed (SheetJS gives 23:59:50 of the day before).
const localDay=(date:Date)=>{const d=new Date(date.getTime()+30000);return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;};

/** Reads the first worksheet of an Excel file; date cells become 2026-11-02. */
export async function readLeaveSheet(file:File):Promise<LeaveSheetLine[]>{
  if(!/\.xlsx?$/i.test(file.name))throw new Error('Choose an Excel file (.xlsx or .xls).');
  if(file.size>1_500_000)throw new Error('Choose an Excel file smaller than 1.5 MB.');
  const {read,utils}=await import('xlsx');
  const workbook=read(new Uint8Array(await file.arrayBuffer()),{type:'array',cellDates:true});
  const sheet=workbook.Sheets[workbook.SheetNames[0]];
  if(!sheet)throw new Error('The Excel file has no worksheet.');
  const rows=utils.sheet_to_json<unknown[]>(sheet,{header:1,raw:true,defval:''}).map(row=>row.map(cell=>cell instanceof Date?localDay(cell):cell));
  const lines=leaveSheetLines(rows);
  if(!lines.length||lines.length>500)throw new Error('Choose an Excel file with 1–500 leave lines.');
  return lines;
}

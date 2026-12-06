import {headingDate} from './manualAttendanceSheet';

export const RECTIFICATION_COLUMNS=['Employee ID','Name','Designation','Date','Bio Att','Rectified','Rectification Reason','Manual Att','Remark'];
export type RectificationImportRow={row:number;employeeId:string;date:string;bio:string;rectified:string;reason:string};

const text=(value:unknown)=>value===null||value===undefined?'':String(value).trim();
const key=(value:unknown)=>text(value).toLowerCase().replace(/[^a-z0-9]+/g,'');
const REQUIRED:Record<string,string>={employeeid:'Employee ID',date:'Date',bioatt:'Bio Att',rectified:'Rectified',rectificationreason:'Rectification Reason'};

export function parseRectificationRows(rows:unknown[][]):RectificationImportRow[]{
 const headings=(rows[0]||[]).map(key),at=Object.fromEntries(headings.map((h,i)=>[h,i]));
 const missing=Object.entries(REQUIRED).filter(([k])=>at[k]===undefined).map(([,label])=>label);
 if(missing.length)throw new Error(`The rectification Excel is missing: ${missing.join(', ')}. Export a fresh file and fill only Rectified and Rectification Reason.`);
 const out:RectificationImportRow[]=[];
 for(let i=1;i<rows.length;i++){
  const row=rows[i]||[],employeeId=text(row[at.employeeid]);
  if(!employeeId&&!row.some(v=>text(v)))continue;
  const rawDate=row[at.date],date=headingDate(rawDate)||headingDate(text(rawDate));
  out.push({row:i+1,employeeId,date,bio:text(row[at.bioatt]).toUpperCase(),rectified:text(row[at.rectified]).toUpperCase(),reason:text(row[at.rectificationreason])});
 }
 if(!out.length)throw new Error('The rectification Excel has no data rows.');
 return out;
}

export async function readRectificationExcel(file:File){
 if(!/\.xlsx?$/i.test(file.name))throw new Error('Choose an Excel file (.xlsx or .xls).');
 const {read,utils}=await import('xlsx');
 let book;try{book=read(new Uint8Array(await file.arrayBuffer()),{type:'array',cellDates:true});}catch{throw new Error('This file could not be opened as an Excel workbook. Export a fresh rectification file and try again.');}
 const sheet=book.Sheets[book.SheetNames[0]];if(!sheet)throw new Error('The Excel file has no worksheet.');
 return parseRectificationRows(utils.sheet_to_json<unknown[]>(sheet,{header:1,raw:true,defval:'',blankrows:false}));
}

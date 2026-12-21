import {downloadBlob,prepareImport,type Field} from './api';
import {smartPrintAccount} from './smartPrint/smartPrintStore';
import {XLSX_TYPE,reportTop,xlsxFile,type XlsxSheet} from '../server/xlsx-file.mjs';
export const excelAccept='.xlsx,.xls,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel';
/** What a download is: a report has its title, site and dates above coloured headings and its amounts as numbers. Without
 * `title` the headings stay on line 1 and every cell as given: the files HR reads back (templates, imports). */
export type ExcelLook={title?:string;lines?:string[];totals?:number;accent?:string;sheetName?:string};
export const excelStamp=()=>new Date().toLocaleString('en-IN',{timeZone:'Asia/Kolkata',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',hour12:false}).replace(/\//g,'-');
const records=(count:number)=>`${count.toLocaleString('en-IN')} record${count===1?'':'s'} · Made ${excelStamp()}${smartPrintAccount().name?` by ${smartPrintAccount().name}`:''}`;
const excelName=(name:string)=>name.replace(/\.(csv|xlsx?)$/i,'')+'.xlsx';
const words=(name:string)=>name.replace(/\.xlsx$/i,'').replace(/[-_]+/g,' ').trim();
const sheetOf=(name:string,columns:readonly string[],rows:readonly (readonly unknown[])[],look:ExcelLook):XlsxSheet=>({name,columns,rows,
 ...(look.title?{top:reportTop(look.title,[...(look.lines||[]),records(rows.length-(look.totals||0))]),report:true}:{}),...(look.totals?{totals:look.totals}:{})});
const grid=(columns:readonly string[],rows:readonly Record<string,unknown>[])=>rows.map(row=>columns.map(column=>row[column]??''));
/** The one Excel writer of HR Pulse (server/xlsx-file.mjs), for lines given as arrays (headings may repeat). */
export async function gridBuffer(columns:readonly string[],rows:readonly (readonly unknown[])[],look:ExcelLook={}){
 return (await xlsxFile({title:look.title||look.sheetName||'Data',accent:look.accent,sheets:[sheetOf(look.sheetName||look.title||'Data',columns,rows,look)]})).buffer;
}
export async function sheetsBuffer(title:string,sheets:readonly XlsxSheet[]){return (await xlsxFile({title,sheets})).buffer;}
export const saveExcel=(name:string,data:ArrayBuffer)=>downloadBlob(excelName(name),new Blob([data],{type:XLSX_TYPE}));
export const excelBuffer=(columns:string[],rows:Record<string,unknown>[],look:ExcelLook={}):Promise<ArrayBuffer>=>gridBuffer(columns,grid(columns,rows),look);
export async function downloadExcel(name:string,columns:string[],rows:Record<string,unknown>[],look:ExcelLook={}){
 saveExcel(name,await excelBuffer(columns,rows,{sheetName:look.title?undefined:words(excelName(name)).slice(0,31),...look}));
}
/** The Excel files sent with a Telegram message. */
export const base64Of=(data:ArrayBuffer)=>{const bytes=new Uint8Array(data);let text='';for(let at=0;at<bytes.length;at+=32768)text+=String.fromCharCode(...bytes.subarray(at,at+32768));return btoa(text);};
export async function excelImportSource(file:File){
 if(!/\.xlsx?$/i.test(file.name))throw new Error('Choose an Excel file (.xlsx or .xls).');
 if(file.size>1_500_000)throw new Error('Choose an Excel file smaller than 1.5 MB.');
 const {read,utils}=await import('xlsx');
 const workbook=read(new Uint8Array(await file.arrayBuffer()),{type:'array',cellDates:true});
 const sheet=workbook.Sheets[workbook.SheetNames[0]];
 if(!sheet)throw new Error('The Excel file has no worksheet.');
 for(const cell of Object.values(sheet))if(cell&&typeof cell==='object'&&'t' in cell&&cell.t==='d'&&'v' in cell){
  cell.w=new Date(cell.v as string|number|Date).toISOString().slice(0,10);
 }
 return utils.sheet_to_csv(sheet,{blankrows:false});
}
export async function readExcelImport(file:File,fields:Field[],columns?:{key:string;label:string}[]){
 try{return prepareImport(await excelImportSource(file),fields,columns);}
 catch(error){throw new Error((error instanceof Error?error.message:String(error)).replace(/CSV/g,'Excel'));}
}
/** One workbook of several sheets, each a report of its own. */
export async function downloadWorkbook(name:string,sheets:{name:string;columns:string[];rows:Record<string,unknown>[]}[],title=words(excelName(name))){
 saveExcel(name,await sheetsBuffer(title,sheets.map(part=>sheetOf(part.name,part.columns,grid(part.columns,part.rows),{title:part.name,lines:[title]}))));
}

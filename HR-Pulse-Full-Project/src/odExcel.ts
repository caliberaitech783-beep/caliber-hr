/* OD requests: Export Excel and Import Excel (owner, 1 Dec 2026: "i need import nad export option").
 * The export and the template use the same headings, so an exported file can be read back (extra columns are ignored and
 * the server holds an OD that is already there). */
import type {Lookup,RecordRow} from './api';
import {progressView} from './RequestProgress';

/** One OD line read from a sheet, as it is sent to the server (od-import.mjs reads and places it). */
export type OdSheetLine={line:number;employeeId:string;employeeName:string;site:string;dutyType:string;fromDate:string;toDate:string;vtcCentre:string;visitLocation:string;purpose:string;authorityName:string;reportingTo:string;department:string;designation:string};

/** The template's headings: the ones Import Excel reads. */
export const OD_TEMPLATE_HEADINGS=['Employee ID','Employee name','Site','Duty type','From date','To date','VTC centre / course','Place to visit','Purpose','Authority name','Reporting to','Department','Designation'];

const fold=(value:unknown)=>String(value??'').toLowerCase().replace(/[^a-z0-9]/g,'');
const HEADINGS:Record<string,keyof Omit<OdSheetLine,'line'>>={
  employeeid:'employeeId',empid:'employeeId',employeecode:'employeeId',empcode:'employeeId',employeeno:'employeeId',
  employeename:'employeeName',name:'employeeName',
  site:'site',sitelocation:'site',siteoffice:'site',
  dutytype:'dutyType',
  fromdate:'fromDate',from:'fromDate',oddate:'fromDate',outdutydate:'fromDate',
  todate:'toDate',to:'toDate',
  vtccentrecourse:'vtcCentre',vtccentre:'vtcCentre',vtccenter:'vtcCentre',
  placetovisit:'visitLocation',locationplacetovisit:'visitLocation',visitlocation:'visitLocation',place:'visitLocation',
  purpose:'purpose',purposeofoutduty:'purpose',
  authorityname:'authorityName',authority:'authorityName',
  reportingto:'reportingTo',
  department:'department',designation:'designation',
};

/** The lines of a sheet (rows of cell text). Headings are found on the first row that has an Employee ID heading. */
export function odSheetLines(rows:unknown[][]):OdSheetLine[]{
  const head=rows.findIndex(row=>row.some(cell=>HEADINGS[fold(cell)]==='employeeId'));
  if(head<0)throw new Error('The sheet has no Employee ID heading. Download the template for the headings.');
  const keys=rows[head].map(cell=>HEADINGS[fold(cell)]);
  for(const needed of ['fromDate','visitLocation','purpose'] as const)if(!keys.includes(needed))throw new Error(`The sheet has no ${needed==='fromDate'?'From date':needed==='visitLocation'?'Place to visit':'Purpose'} heading. Download the template for the headings.`);
  const lines:OdSheetLine[]=[];
  rows.slice(head+1).forEach((row,offset)=>{
    if(!row.some(cell=>String(cell??'').trim()))return;
    const line:OdSheetLine={line:head+offset+2,employeeId:'',employeeName:'',site:'',dutyType:'',fromDate:'',toDate:'',vtcCentre:'',visitLocation:'',purpose:'',authorityName:'',reportingTo:'',department:'',designation:''};
    keys.forEach((key,column)=>{if(key&&!line[key])line[key]=String(row[column]??'').trim();});
    lines.push(line);
  });
  return lines;
}

/** Reads the first worksheet of an Excel file; date cells become 2026-12-01. */
export async function readOdSheet(file:File):Promise<OdSheetLine[]>{
  if(!/\.xlsx?$/i.test(file.name))throw new Error('Choose an Excel file (.xlsx or .xls).');
  if(file.size>1_500_000)throw new Error('Choose an Excel file smaller than 1.5 MB.');
  const {read,utils}=await import('xlsx');
  const workbook=read(new Uint8Array(await file.arrayBuffer()),{type:'array',cellDates:true});
  const sheet=workbook.Sheets[workbook.SheetNames[0]];
  if(!sheet)throw new Error('The Excel file has no worksheet.');
  const rows=utils.sheet_to_json<unknown[]>(sheet,{header:1,raw:true,defval:''}).map(row=>row.map(cell=>cell instanceof Date?localDay(cell):cell));
  const lines=odSheetLines(rows);
  if(!lines.length||lines.length>500)throw new Error('Choose an Excel file with 1–500 OD lines.');
  return lines;
}
// A date cell is a day: read it in the browser's time zone, where the sheet was typed.
const localDay=(date:Date)=>{const d=new Date(date.getTime()+30000);return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;};

const day=(value:unknown)=>{const s=String(value||'');return /^\d{4}-\d{2}-\d{2}$/.test(s)?s.slice(8,10)+'-'+s.slice(5,7)+'-'+s.slice(0,4):s;};
const stamp=(at?:string)=>at?new Date(at).toLocaleString('en-IN',{day:'2-digit',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit',hour12:false}):'';

export const OD_EXPORT_HEADINGS=['OD reference','Employee ID','Employee name','Company','Department','Designation','Site','Duty type','VTC centre / course','From date','To date','Place to visit','Purpose of out duty','Authority name','Reporting to','Status','Approval','Approval steps','Last updated'];

/** One Excel line per OD request, with its approval steps (✓ approved with the time, ✗ rejected, … waiting). */
export function odExportRows(rows:RecordRow[],byId:Map<string,Lookup>):Record<string,unknown>[]{
  return rows.map(row=>{
    const d=row.data,employee=byId.get(String(d.employeeId||'')),view=progressView(row.status,row.progress as Parameters<typeof progressView>[1]);
    const steps=view.steps.map(step=>`${step.label} ${step.state==='done'?'✓'+(step.at?' '+stamp(step.at):''):step.state==='rejected'?'✗':step.state==='current'?'(waiting)':'—'}`).join(' → ');
    return {
      'OD reference':row.code,
      'Employee ID':String(d.empCode||employee?.code||''),
      'Employee name':String(d.name||employee?.name||''),
      'Company':byId.get(String(d.companyId||''))?.name||'',
      'Department':String(d.department||''),
      'Designation':String(d.designation||''),
      'Site':byId.get(String(d.siteId||''))?.name||'',
      'Duty type':String(d.dutyType||'On duty'),
      'VTC centre / course':String(d.vtcCentre||''),
      'From date':day(d.outDutyDate),
      'To date':day(d.toDate),
      'Place to visit':String(d.visitLocation||''),
      'Purpose of out duty':String(d.purpose||''),
      'Authority name':String(d.authorityName||''),
      'Reporting to':String(d.authoritySignature||''),
      'Status':row.status,
      'Approval':view.summary,
      'Approval steps':steps,
      'Last updated':row.updated_at?new Date(row.updated_at).toLocaleString('en-IN'):'',
    };
  });
}

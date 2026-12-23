import {xlsxFile, XLSX_TYPE} from '../server/xlsx-file.mjs';
import {readEmployeeMasterUpdateSheets} from '../server/employee-master-update-sheet.mjs';

/* The one Excel layout of Employee Master (owner, 23 Dec 2026: "whatever the columns are present in the employee master,
   everything should be present serial number wise"; "Yes, build it"): Serial No, Employee ID, Name, Site / Office, then
   the tabs in the page's order with their columns in the screen's order, one column once. Line 1 names the tab over its
   columns; line 2 is the headings, on one line each; Import finds that line by its Employee ID heading. A column the
   upload does not change (Status, Region, a second column of the same detail) says so in its heading. The blank format,
   "current data, to correct" and Export › Excel, one sheet are this file. */
export const EMPLOYEE_MASTER_SHEET_ACCENT = '#522E90';
export const NOT_READ = ' (not changed by upload)';
export type SheetColumn = {key:string;label:string;width?:number};
export type SheetTab = {name:string;columns:SheetColumn[]};

/** The columns of the file, each once, in the order of the tabs, with the bands over them. */
export function employeeMasterLayout(identity:SheetColumn[],tabs:SheetTab[]) {
  const taken = new Set(identity.map(column=>column.key)), groups:{name:string;columns:SheetColumn[]}[] = [];
  for (const tab of tabs) {
    const columns = tab.columns.filter(column=>!taken.has(column.key)&&(taken.add(column.key),true));
    if (columns.length) groups.push({name:tab.name,columns});
  }
  const columns = [...identity,...groups.flatMap(group=>group.columns)];
  // What Import reads of these headings, asked of the reader itself: the first column of a detail, never Status or Region.
  const read = readEmployeeMasterUpdateSheets([{name:'layout',rows:[columns.map(column=>column.label),columns.map((_,index)=>index?'x':'CMLL1')]}]).sheets[0]?.mapping??[];
  const headings = columns.map((column,index)=>read[index]?.to?column.label:column.label+NOT_READ);
  return {columns,headings,bands:[{label:'',span:1},{label:'Employee',span:identity.length},...groups.map(group=>({label:group.name,span:group.columns.length}))]};
}

export async function employeeMasterSheet(title:string,identity:SheetColumn[],tabs:SheetTab[],rows:Record<string,unknown>[],value:(row:Record<string,unknown>,key:string)=>string) {
  const {columns,headings,bands} = employeeMasterLayout(identity,tabs);
  const data = await xlsxFile({title,accent:EMPLOYEE_MASTER_SHEET_ACCENT,sheets:[{name:title,bands,plainHead:true,
    columns:[{label:'Serial No',width:11},...columns.map((column,index)=>({label:headings[index].toUpperCase(),...(column.width?{width:column.width}:{})}))],
    rows:rows.map((row,index)=>[index+1,...columns.map(column=>value(row,column.key))])}]});
  return new Blob([data],{type:XLSX_TYPE});
}

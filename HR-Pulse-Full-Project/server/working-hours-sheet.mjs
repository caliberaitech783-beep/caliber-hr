// Reads the sites' hour-wise Excel for the Working Hours update (working-hours-import.mjs). Used by the browser, so
// it imports nothing of the server. The workbook has one sheet per site and every site lays its sheet out
// differently, so the columns are found by what is in them, not by their headings: the Employee ID column is the
// one full of CMPL / CMLL numbers, the hours column the one full of "8 hrs" / "12 HRS" / "8 Hrs Day & Night".
// Only work-contact and posting columns needed for a new Employee Master line are
// read with the ID/name/hours. Aadhaar, bank, salary and other columns stay local.
import {sheetWorkingHours} from './working-hours.mjs';

const text = value => value === null || value === undefined ? '' : String(value).trim();
const idCell = value => /^(?:CMPL|CMLL)\s*-?\s*\d{1,7}$/i.test(text(value));
const nameHeading = value => /^(?:employee'?s?\s+name|name\s+of\s+employees?|employee\s+name|full\s+name|name)$/i.test(text(value));
const detailHeadings={department:['DEPARTMENT','DEPT'],designation:['DESIGNATION','POST'],category:['CATEGORY','EMPLOYEECATEGORY','EMPLOYMENTCATEGORY'],reportingTo:['REPORTINGTO','REPORTINGMANAGER'],contact:['CONTACT','CONTACTNO','MOBILE','MOBILENO','PHONENO'],email:['EMAIL','EMAILID','WORKEMAIL'],status:['STATUS','EMPLOYEESTATUS']};

// sheets: [{name, rows: unknown[][]}] as read from the workbook, headings in the first row.
export function readWorkingHoursSheets(sheets) {
  const entries = [], problems = [], summary = [];
  for (const sheet of Array.isArray(sheets) ? sheets : []) {
    const name = text(sheet?.name), rows = Array.isArray(sheet?.rows) ? sheet.rows : [];
    const body = rows.slice(1).map((row,index)=>({row:index+2,cells:Array.isArray(row)?row:[]})).filter(({cells})=>cells.some(cell=>text(cell)));
    const width = rows.reduce((max,row)=>Math.max(max,Array.isArray(row)?row.length:0),0);
    const count = test => Array.from({length:width},(_,column)=>body.filter(({cells})=>test(cells[column])).length);
    const best = counts => counts.reduce((top,value,column)=>value>counts[top]?column:top,0);
    const ids = count(idCell), hours = count(value=>Boolean(sheetWorkingHours(value))&&!/^\d+(\.\d+)?$/.test(text(value)));
    const idHeading=(rows[0]||[]).findIndex(value=>/^(EMPLOYEEID|EMPLOYEECODE|EMPID|EMPCODE|EMPLOYEENO)$/.test(text(value).toUpperCase().replace(/[^A-Z]/g,'')));
    const validId=value=>idCell(value)||(idHeading>=0&&/^\d{1,9}$/.test(text(value))&&Number(value)>0);
    if(idHeading>=0)ids[idHeading]=body.filter(({cells})=>validId(cells[idHeading])).length;
    const hoursHeading=(rows[0]||[]).findIndex(value=>/^(WORKINGHOURS|SHIFTHOURS|WHRS|HOURS)$/.test(text(value).toUpperCase().replace(/[^A-Z]/g,'')));
    if(hoursHeading>=0)hours[hoursHeading]=body.filter(({cells})=>Boolean(sheetWorkingHours(cells[hoursHeading]))).length;
    const idColumn = idHeading>=0&&ids[idHeading]?idHeading:best(ids), hoursColumn = hoursHeading>=0&&hours[hoursHeading]?hoursHeading:best(hours);
    const heading = column => text(rows[0]?.[column]);
    if (!body.length || !width || ids[idColumn]*2 < body.length || hours[hoursColumn]*2 < body.length) {
      summary.push({sheet:name,rows:body.length,read:0,note:'No Employee ID column and hours column were found on this sheet. It was left out.'});
      continue;
    }
    const nameColumn = (Array.isArray(rows[0])?rows[0]:[]).findIndex(nameHeading);
    const detailColumns=Object.entries(detailHeadings).map(([key,aliases])=>[key,(rows[0]||[]).findIndex(value=>aliases.includes(text(value).toUpperCase().replace(/[^A-Z]/g,'')))]);
    let read = 0;
    for (const {row,cells} of body) {
      const employeeId = text(cells[idColumn]).toUpperCase().replace(/[\s-]+/g,''), raw = text(cells[hoursColumn]);
      const person = nameColumn>=0 ? text(cells[nameColumn]) : '';
      if (!(idCell(cells[idColumn])||(idColumn===idHeading&&validId(cells[idColumn])))) { problems.push({sheet:name,row,employeeId:text(cells[idColumn]),name:person,hours:raw,reason:'No Employee ID on this row'}); continue; }
      const value = sheetWorkingHours(raw);
      if (!value) { problems.push({sheet:name,row,employeeId,name:person,hours:raw,reason:raw?'Hours not understood (8, 9, 10, 11 or 12 hours)':'No hours on this row'}); continue; }
      const details=Object.fromEntries(detailColumns.filter(([,column])=>column>=0&&text(cells[column])).map(([key,column])=>[key,text(cells[column])]));
      entries.push({sheet:name,row,employeeId,name:person,hours:value,...(Object.keys(details).length?{details}:{})});
      read++;
    }
    summary.push({sheet:name,rows:body.length,read,idColumn:heading(idColumn),hoursColumn:heading(hoursColumn)});
  }
  return {entries,problems,sheets:summary};
}

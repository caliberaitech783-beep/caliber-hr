// Reads an Employee Master update workbook (employee-master-update.mjs). Used by the browser, so it imports nothing of
// the server. Columns are found by their headings, in the first row that has an Employee ID heading (one of the first
// ten). Only the columns the update may change are read; Status, Skill, Salary Scheme, Region, Aadhaar, bank and
// every other column stay in the workbook and are listed as not used.
const text = value => value === null || value === undefined ? '' : String(value).trim();
const key = value => text(value).toUpperCase().replace(/[^A-Z0-9]/g,'');

export const UPDATE_FIELDS = Object.freeze([
  ['name','Name'],['department','Department'],['designation','Designation'],['category','Category'],
  ['reportingTo','Reporting To'],['contact','Contact'],['email','Email'],['workingHours','Working Hours'],['aFormNo','A-Form No'],['accommodation','Camp / Non-Camp'],['messPlan','Mess Plan'],['weeklyOff','Weekly Off'],['joiningDate','Joining Date'],
]);
/* Import Salary Details (owner, 3 Dec 2026: "specific import button for specific salary details"): the Salary Details
   tab's own Excel, read back. Name is read only to check the person; only these fields are changed. */
export const SALARY_UPDATE_FIELDS = Object.freeze([
  ['salaryScheme','Salary Scheme'],['skill','Skill'],['monthlyGrossSalary','Monthly Gross Salary'],['fixedSalary','Non-HPC Fixed Salary'],
  ['accommodation','Camp / Non-Camp'],['messPlan','Mess Plan'],
]);
/** The fields a file updates: section '' = Update from Excel, 'salary' = Import Salary Details. */
export const sectionFields = section => section==='salary' ? [['name','Name'],...SALARY_UPDATE_FIELDS] : UPDATE_FIELDS;
const headings = {
  employeeId:['EMPLOYEEID','EMPLOYEECODE','EMPID','EMPCODE','EMPLOYEENO'],
  name:['NAME','EMPLOYEENAME','EMPLOYEESNAME','NAMEOFEMPLOYEE','NAMEOFEMPLOYEES','FULLNAME'],
  department:['DEPARTMENT','DEPT'],
  designation:['DESIGNATION'],
  category:['CATEGORY','EMPLOYEECATEGORY'],
  reportingTo:['REPORTINGTO','REPORTINGMANAGER'],
  contact:['CONTACT','CONTACTNO','MOBILE','MOBILENO','PHONENO'],
  email:['EMAIL','EMAILID','WORKEMAIL'],
  workingHours:['WORKINGHOURS','WHRS'],
  accommodation:['CAMPNONCAMP','CAMPORNONCAMP','ACCOMMODATIONCATEGORY','ACCOMMODATIONTYPE','ACCOMMONDATIONTYPE','ACCOMODATIONTYPE','CAMPLOCAL','LOCALNONLOCAL','NONLOCALLOCAL'],
  messPlan:['MESSPLAN','MESSPLANCODE','MESSPLANNAME'],
  weeklyOff:['WEEKLYOFF','WEEKOFF','WEEKLYOFFDAY','WEEKOFFDAY','WODAY','WEEKLYHOLIDAY'],
  aFormNo:['AFORMNO','AFORMNUMBER','FORMANO','FORMANUMBER'],
  joiningDate:['JOININGDATE','DATEOFJOINING','DOJ','JOINDATE','DATEJOINING','DATEOFJOIN','JOININGDT'],
  site:['SITE','SITEOFFICE','SITENAME'],
  salaryScheme:['SALARYSCHEME','SALARYSCHEMENAME','SALARYSTRUCTURESCHEME','SALARYTYPE'],
  skill:['SKILL','SKILLS','SKILLCATEGORY','SKILLLEVEL','SKILLTYPE'],
  monthlyGrossSalary:['MONTHLYGROSSSALARY','GROSSSALARY','MONTHLYGROSS'],
  fixedSalary:['NONHPCFIXEDSALARY','FIXEDSALARY'],
};

// A Joining Date cell (owner, 4 Dec 2026: joining dates are uploaded in HR Pulse; Pulse-II fetches them). Excel keeps a
// date as a day number and shows it in the cell's own format, which may be 11/9/26. When the cell holds a day number
// (rawRows, the sheet read unformatted) the date is taken from it, as DD-MM-YYYY, so it is never guessed.
const dayNumberDate = value => {
  if (typeof value!=='number'||!Number.isFinite(value)||value<18264||value>73415) return '';
  const at = new Date(Date.UTC(1899,11,30)+Math.floor(value)*86400000);
  return `${String(at.getUTCDate()).padStart(2,'0')}-${String(at.getUTCMonth()+1).padStart(2,'0')}-${at.getUTCFullYear()}`;
};
// sheets: [{name, rows: unknown[][], rawRows?: unknown[][]}] as read from the workbook. section: '' or 'salary' (sectionFields).
export function readEmployeeMasterUpdateSheets(sheets, section = '') {
  const entries = [], problems = [], summary = [], fields = sectionFields(section);
  const wanted = new Set(['employeeId','site',...fields.map(([field])=>field)]);
  for (const sheet of Array.isArray(sheets) ? sheets : []) {
    const name = text(sheet?.name), rows = Array.isArray(sheet?.rows) ? sheet.rows : [], rawRows = Array.isArray(sheet?.rawRows) ? sheet.rawRows : [];
    const headingRow = rows.slice(0,10).findIndex(row=>Array.isArray(row)&&row.some(cell=>headings.employeeId.includes(key(cell))));
    if (headingRow<0) { summary.push({sheet:name,rows:Math.max(rows.length-1,0),read:0,used:[],ignored:[],note:'No Employee ID heading was found on this sheet. It was left out.'}); continue; }
    const head = rows[headingRow];
    const columns = {}, used = [], ignored = [];
    head.forEach((cell,column)=>{
      const label = text(cell);
      if (!label) return;
      const field = Object.keys(headings).find(field=>wanted.has(field)&&headings[field].includes(key(cell)));
      if (field && columns[field]===undefined) { columns[field]=column; used.push(label); }
      else ignored.push(label);
    });
    if (columns.name===undefined) { summary.push({sheet:name,rows:Math.max(rows.length-headingRow-1,0),read:0,used,ignored,note:'No Name heading was found on this sheet. It was left out.'}); continue; }
    let read = 0, count = 0;
    rows.slice(headingRow+1).forEach((cells,index)=>{
      if (!Array.isArray(cells)||!cells.some(cell=>text(cell))) return;
      count++;
      const row = headingRow+index+2, employeeId = text(cells[columns.employeeId]).toUpperCase().replace(/[\s-]+/g,''), person = text(cells[columns.name]);
      if (!/^(?:CMPL|CMLL)?\d{1,9}$/.test(employeeId)||!Number(employeeId.replace(/\D/g,''))) { problems.push({sheet:name,row,employeeId,name:person,reason:employeeId?'Employee ID not understood':'No Employee ID on this row'}); return; }
      const rawCells = rawRows[headingRow+1+index];
      const values = Object.fromEntries(fields.filter(([field])=>columns[field]!==undefined).map(([field])=>[field,
        (field==='joiningDate'&&Array.isArray(rawCells)&&dayNumberDate(rawCells[columns[field]]))||text(cells[columns[field]])]));
      entries.push({sheet:name,row,employeeId,site:columns.site===undefined?'':text(cells[columns.site]),values});
      read++;
    });
    summary.push({sheet:name,rows:count,read,used,ignored});
  }
  return {entries,problems,sheets:summary};
}

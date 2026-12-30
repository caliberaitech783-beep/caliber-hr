// Reads an Employee Master update workbook (employee-master-update.mjs). Used by the browser, so it imports nothing of
// the server. Columns are found by their headings, in the first row that has an Employee ID heading (one of the first
// ten). Only the columns the update may change are read; Status, Region and every column that is on none of the four
// tabs stay in the workbook and are listed as not used.
import {MERGED_COLUMNS,mergedColumnOf} from './employee-master-columns.mjs';

const text = value => value === null || value === undefined ? '' : String(value).trim();
const key = value => text(value).toUpperCase().replace(/[^A-Z0-9]/g,'');

// Columns of the Employee Master tabs that are kept as the workbook wrote them (field "source:KEY"). The labels are
// those of Update Existing Employee (src/employeeUpdateSections.ts); the test keeps the two lists alike.
const sourceFields = labels => labels.map(label=>['source:'+key(label),label]);
export const PERSONAL_LABELS = Object.freeze(['Joining Category *','Leave Available','Full Name as per Aadhar','Full Name *','Marital Status',
  'Father / Spouse Name *','Date of Birth','Gender','Caste/category','Identification mark','BLOOD GROUP','Mobile *','Alternate Mobile',
  'Candidate E-mail *','Aadhaar No. *','PAN No.','UAN','ESIC Applicable','Present Address','Reference Type','Reference Name',
  'Permanent Address','Emergency Contact Name','Emergency Contact Number']);
export const POSTING_LABELS = Object.freeze(['Sub-department *','Grade','Employee Category','Shift *','Resident','Employment Type','Probation Period',
  'Confirmation Status','Trial Form No.','Trial Result','Cost Centre / Project Code']);
export const PAY_LABELS = Object.freeze(['Govt Wage Rate (per day)','Gross Salary (for 26 days)','Site / Project','Mess Deduction',
  'Special Approval (food)','PT State']);
export const BANK_LABELS = Object.freeze(['New Account No','Payment Mode']);
/* The driving licence (owner, 21 Dec 2026, Licence-Link-Preview.html point 5): Update from Excel fills a DL number or
   DL valid upto that is not on record; one that is on record changes only through Update licence (RHR's OTP). */
export const LICENCE_LABELS = Object.freeze(['DL Number','DL Valid Upto']);
/* The rebuilt Employee Master (owner, 23 Dec 2026): the details that were on no tab are updated from Excel too. Each
   label's key is the merged column's own key (employee-master-columns.mjs), so the file's value is what the tab shows. */
export const STATUTORY_LABELS = Object.freeze(['PF Account No','PF Deduction','ESIC Account No','ESIC Establishment Code','VT Certificate No.',
  'VTC Date From','VTC Valid Upto','IME Number','IME Date','IME Expired Date','Medical Book','Medical Batch','DL Class Date']);
/* Every column of Employee Master is in its Excel files (owner, 23 Dec 2026: "whatever the columns are present in the
   employee master, everything should be present"), so the file updates these tabs too. A family member's Aadhaar
   Number and Contact No. are not here: their headings are the employee's own Aadhaar and Contact. */
export const EDUCATION_LABELS = Object.freeze(['Qualification','Board / University','Institute / College','Year of Passing','Percentage / CGPA']);
export const FAMILY_LABELS = Object.freeze(['Family Member Name','Relationship','Family Date of Birth','Occupation','Dependent? (Y/N)']);
export const EXPERIENCE_LABELS = Object.freeze(['Employer Name','Previous Designation','From Date','To Date','Last Drawn Salary','Reason for Leaving']);
export const MORE_LABELS = Object.freeze(['Dist','State','Pincode','Nominee Name','Duty Hrs','Reports To Employee Code','Employment Status','Last Working Date']);

const JOB_FIELDS = [
  ['name','Name'],['department','Department'],['designation','Designation'],['category','Category'],
  ['reportingTo','Reporting To'],['contact','Contact'],['email','Email'],['workingHours','Working Hours'],['aFormNo','A-Form No'],['accommodation','Camp / Non-Camp'],['messPlan','Mess Plan'],['weeklyOff','Weekly Off'],['joiningDate','Joining Date'],
];
/* Import Salary Details (owner, 3 Dec 2026: "specific import button for specific salary details"): the Salary Details
   tab's own Excel, read back. Name is read only to check the person; only these fields are changed. */
export const SALARY_UPDATE_FIELDS = Object.freeze([
  ['salaryScheme','Salary Scheme'],['skill','Skill'],['monthlyGrossSalary','Monthly Gross Salary'],['fixedSalary','Non-HPC Fixed Salary'],
  ['accommodation','Camp / Non-Camp'],['messPlan','Mess Plan'],
]);
/* Import Bank Details on the Bank Details tab: only the bank columns, for somebody who changes nothing else. */
/* A second bank account (owner, 30 Dec 2026: "add the second bank account in Employee Master import also"): four columns of
   their own. They are never written on the line: the account is added to the employee's Bank accounts as Inactive
   (employee-master-update.mjs). */
export const SECOND_BANK_FIELDS = Object.freeze([
  ['secondBankName','Second Bank Name'],['secondAccountNo','Second Account No'],['secondIfsc','Second IFSC Code'],['secondBranch','Second Branch Name'],
]);
export const BANK_UPDATE_FIELDS = Object.freeze([
  ['accountNo','Bank Account No'],['bankName','Bank Name'],['ifscCode','IFSC Code'],['branch','Branch'],...sourceFields(BANK_LABELS),...SECOND_BANK_FIELDS,
]);
/* Update from Excel (owner, 12 Dec 2026: "while uploading everything at once, all tabs need to be updated at once"):
   Joining & Personal, Job & Posting, Salary and Bank Details. */
export const UPDATE_FIELDS = Object.freeze([...new Map([...JOB_FIELDS,...SALARY_UPDATE_FIELDS,...BANK_UPDATE_FIELDS,
  ...sourceFields([...PERSONAL_LABELS,...POSTING_LABELS,...PAY_LABELS,...LICENCE_LABELS,...STATUTORY_LABELS,...MORE_LABELS,...EDUCATION_LABELS,...FAMILY_LABELS,...EXPERIENCE_LABELS])]).entries()]);
/** The fields a file updates: '' = Update from Excel, 'salary' = Import Salary Details, 'bank' = Import Bank Details. */
export const sectionFields = section => section==='salary' ? [['name','Name'],...SALARY_UPDATE_FIELDS]
  : section==='bank' ? [['name','Name'],...BANK_UPDATE_FIELDS] : UPDATE_FIELDS;
const headings = {
  employeeId:['EMPLOYEEID','EMPLOYEECODE','EMPID','EMPCODE','EMPLOYEENO'],
  name:['NAME','EMPLOYEENAME','EMPLOYEESNAME','NAMEOFEMPLOYEE','NAMEOFEMPLOYEES','FULLNAME'],
  department:['DEPARTMENT','DEPT'],
  designation:['DESIGNATION'],
  category:['CATEGORY','EMPLOYEECATEGORY'],
  reportingTo:['REPORTINGTO','REPORTINGMANAGER'],
  contact:['CONTACT','CONTACTNO','MOBILE','MOBILENO','PHONENO','MOBILENUMBER','PERSONALMOBILENO'],
  email:['EMAIL','EMAILID','WORKEMAIL','CANDIDATEEMAIL'],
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
  accountNo:['BANKACCOUNTNO','ACCOUNTNO','ACCOUNTNUMBER','ACNO','ACNUMBER','BANKACNO','BANKACCOUNTNUMBER'],
  bankName:['BANKNAME','NAMEOFBANK','NAMEOFTHEBANK'],
  ifscCode:['IFSCCODE','IFSC'],
  branch:['BRANCH','BRANCHNAME','BANKBRANCH'],
  secondBankName:['SECONDBANKNAME','2NDBANKNAME','BANKNAME2','SECONDBANK'],
  secondAccountNo:['SECONDACCOUNTNO','SECONDBANKACCOUNTNO','SECONDACCOUNTNUMBER','SECONDACNO','2NDACCOUNTNO','ACCOUNTNO2','BANKACCOUNTNO2'],
  secondIfsc:['SECONDIFSCCODE','SECONDIFSC','2NDIFSCCODE','IFSCCODE2','IFSC2'],
  secondBranch:['SECONDBRANCHNAME','SECONDBRANCH','2NDBRANCH','BRANCHNAME2','BRANCH2'],
};
// After the fixed columns, so a heading both could take ("Mobile *", "Full Name *") goes to the fixed field first.
// A source column takes every spelling of its merged column (AADHAR NO, AADHAR NUMBER → Aadhaar No.), so a site's own
// file updates the column the tab shows. An address is made of parts: only its own heading is read into it.
for (const [field] of UPDATE_FIELDS) if (field.startsWith('source:')) {
  const own=field.slice(7), merged=mergedColumnOf(own);
  headings[field]=merged&&merged.key===own&&!merged.join ? [...merged.keys] : [own];
}
headings['source:DIST'].push('DISTRICT');
headings['source:DLNUMBER'].push('DLNO','DRIVINGLICENCENO','DRIVINGLICENSENO','DRIVINGLICENCENUMBER','DRIVINGLICENSENUMBER','LICENCENO','LICENSENO');
headings['source:DLVALIDUPTO'].push('DLVALIDITY','LICENCEVALIDITY','LICENSEVALIDITY','DLVALIDTILL','DLEXPIRYDATE','DLEXPIRY');

// Long numbers: Excel shows an account or Aadhaar number typed as a number as 4.83402E+11, so the number itself is read.
const dateFields = new Set(MERGED_COLUMNS.filter(entry=>entry.kind==='date').map(entry=>'source:'+entry.key));
const longNumbers = new Set(['accountNo','secondAccountNo','contact',...['New Account No','Aadhaar No. *','UAN','Mobile *','Alternate Mobile','Emergency Contact Number','PF Account No','ESIC Account No'].map(label=>'source:'+key(label))]);
const cellText = (field,shown,raw) => {
  if ((field==='joiningDate'||dateFields.has(field))&&dayNumberDate(raw)) return dayNumberDate(raw);
  if (longNumbers.has(field)&&!/^\d+$/.test(text(shown))&&Number.isSafeInteger(raw)) return String(raw);
  return text(shown);
};

// A Joining Date cell (owner, 4 Dec 2026: joining dates are uploaded in HR Pulse; Pulse-II fetches them). Excel keeps a
// date as a day number and shows it in the cell's own format, which may be 11/9/26. When the cell holds a day number
// (rawRows, the sheet read unformatted) the date is taken from it, as DD-MM-YYYY, so it is never guessed.
const dayNumberDate = value => {
  if (typeof value!=='number'||!Number.isFinite(value)||value<18264||value>73415) return '';
  const at = new Date(Date.UTC(1899,11,30)+Math.floor(value)*86400000);
  return `${String(at.getUTCDate()).padStart(2,'0')}-${String(at.getUTCMonth()+1).padStart(2,'0')}-${at.getUTCFullYear()}`;
};
const fieldNames = new Map([['employeeId','Employee ID'],['site','Site / Office'],...UPDATE_FIELDS]);
const fieldLabel = field => (field.startsWith('source:')&&mergedColumnOf(field.slice(7))?.label) || fieldNames.get(field) || field;
/* A heading HR Pulse does not know (owner, 23 Dec 2026, Import-Export preview point 4) can be pointed by hand: to a
   column the update reads, or kept as a column of its own under Other imported columns ("other"). */
export const OTHER_TARGET = 'other';
// Status, Region and the line number are never changed by a file, and are no column to keep.
const everyHeading = new Set([...Object.values(headings).flat(),'STATUS','REGION','SRNO','SLNO','SNO','SERIALNO','SERIALNUMBER','SR','SL']);
/** The key of a heading that may be kept as a column of its own, or '' (a known heading, part of a merged column, too long). */
export const otherColumnKey = label => { const k = key(label); return /^[A-Z0-9]{2,60}$/.test(k)&&text(label).length<=80&&!everyHeading.has(k)&&!mergedColumnOf(k) ? k : ''; };
// sheets: [{name, rows: unknown[][], rawRows?: unknown[][]}] as read from the workbook. section: '', 'salary' or 'bank'.
// pointed: {HEADINGKEY: an update field | 'other'} for headings no column reads (only with section '').
export function readEmployeeMasterUpdateSheets(sheets, section = '', pointed = {}) {
  const entries = [], problems = [], summary = [], fields = sectionFields(section), extra = new Map();
  const wanted = new Set(['employeeId','site',...fields.map(([field])=>field)]);
  for (const sheet of Array.isArray(sheets) ? sheets : []) {
    const name = text(sheet?.name), rows = Array.isArray(sheet?.rows) ? sheet.rows : [], rawRows = Array.isArray(sheet?.rawRows) ? sheet.rawRows : [];
    const headingRow = rows.slice(0,10).findIndex(row=>Array.isArray(row)&&row.some(cell=>headings.employeeId.includes(key(cell))));
    if (headingRow<0) { summary.push({sheet:name,rows:Math.max(rows.length-1,0),read:0,used:[],ignored:[],note:'No Employee ID heading was found on this sheet. It was left out.'}); continue; }
    const head = rows[headingRow];
    const columns = {}, used = [], ignored = [], mapping = [];
    const filled = column => rows.slice(headingRow+1).filter(cells=>Array.isArray(cells)&&text(cells[column])).length;
    head.forEach((cell,column)=>{
      const label = text(cell);
      if (!label) return;
      const headingKey = key(cell);
      let field = Object.keys(headings).find(field=>wanted.has(field)&&columns[field]===undefined&&headings[field].includes(headingKey)), how = '';
      // A heading no column reads: where HR pointed it, if anywhere.
      const known = Boolean(field)||everyHeading.has(headingKey), target = !section&&!known ? pointed?.[headingKey] : '';
      if (target===OTHER_TARGET&&otherColumnKey(label)&&columns['source:'+headingKey]===undefined) { field='source:'+headingKey; how='other'; if (!extra.has(headingKey)) extra.set(headingKey,label); }
      else if (target&&target!=='employeeId'&&target!=='site'&&wanted.has(target)&&columns[target]===undefined) { field=target; how='pointed'; }
      if (field) { columns[field]=column; used.push(label); }
      else ignored.push(label);
      // Where each column of the file goes (the one Import): to '' = not read. known: a heading HR Pulse reads by itself.
      mapping.push({heading:label,key:headingKey,to:how==='other'?'Other imported columns':field?fieldLabel(field):'',filled:filled(column),known,...(how?{how}:{}),...(!known&&otherColumnKey(label)?{canKeep:true}:{})});
    });
    if (columns.name===undefined) { summary.push({sheet:name,rows:Math.max(rows.length-headingRow-1,0),read:0,used,ignored,mapping,note:'No Name heading was found on this sheet. It was left out.'}); continue; }
    let read = 0, count = 0;
    rows.slice(headingRow+1).forEach((cells,index)=>{
      if (!Array.isArray(cells)||!cells.some(cell=>text(cell))) return;
      count++;
      const row = headingRow+index+2, employeeId = text(cells[columns.employeeId]).toUpperCase().replace(/[\s-]+/g,''), person = text(cells[columns.name]);
      if (!/^(?:CMPL|CMLL)?\d{1,9}$/.test(employeeId)||!Number(employeeId.replace(/\D/g,''))) { problems.push({sheet:name,row,employeeId,name:person,reason:employeeId?'Employee ID not understood':'No Employee ID on this row'}); return; }
      const rawCells = rawRows[headingRow+1+index];
      // A blank cell of the many tab columns is not sent: it never overwrites, and the file stays small.
      const values = Object.fromEntries([...fields,...[...extra.keys()].map(k=>['source:'+k,''])].filter(([field])=>columns[field]!==undefined).map(([field])=>[field,
        cellText(field,cells[columns[field]],Array.isArray(rawCells)?rawCells[columns[field]]:undefined)])
        .filter(([field,value])=>value||!(field.startsWith('source:')||!section&&['accountNo','bankName','ifscCode','branch','secondBankName','secondAccountNo','secondIfsc','secondBranch','salaryScheme','skill','monthlyGrossSalary','fixedSalary'].includes(field))));
      entries.push({sheet:name,row,employeeId,site:columns.site===undefined?'':text(cells[columns.site]),values});
      read++;
    });
    summary.push({sheet:name,rows:count,read,used,ignored,mapping});
  }
  return {entries,problems,sheets:summary,extra:[...extra].map(([key,label])=>({key,label}))};
}

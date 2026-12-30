import {employeeRegisterPage,employeeRegisterLabels,registerSearchSql,statusKeySql} from './employee-register-page.mjs';
import {PERSON_FORM_FIELDS,MASTER_FIELDS as MANDATORY_FIELDS} from './person-form-fields.mjs';
import {mergeSourceValues,mergeSourceColumns,statusGroupLabel} from './employee-master-columns.mjs';
import {normalizeSearchText} from './smart-search.mjs';
import {displaySalaryClassification,salarySchemeCode,salaryAmount,skillCode,isSiteStaffScheme} from './salary-classification.mjs';
import {payrollClassification} from './payroll-classification.mjs';
import { randomUUID } from 'node:crypto';
import { grantedMenus } from './modules.mjs';
import { siteIds } from './scope.mjs';
import {employeeNumber,typedIdProblem,numberHolders,holderLine,samePerson} from './employee-number.mjs';
import {loadWorkingHours,normalizeWorkingHours,workingHoursProblem} from './working-hours.mjs';
import {accommodationValue,accommodationLabel,messPlanValue,messPlanLabel} from './mess-rule.mjs';
import {loadMessMaster} from './mess-master.mjs';
import {weeklyOffValue} from './weekly-off.mjs';
import {separationMarks} from './separation-marks.mjs';
import {deleteOnlyHere, mayDeleteEmployee} from './employee-delete-rules.mjs';
import {PERSONAL_LABELS,POSTING_LABELS,PAY_LABELS,BANK_LABELS} from './employee-master-update-sheet.mjs';

const kind = 'employeeMasterRegister';
const pageSize = 50;
// Keep the imported source rows while hiding unused formulas and entries
// sourced solely from workbook tabs excluded from the register.
export const isEmployeeEntry = `hr_employee_register_visible(site_code,name,data)`;
const siteNames = {
  'NCL-DUDE': 'Dudhichua OB East',
  'NCL-DUDW': 'Dudhichua OB West',
  'NCL-JAYANT': 'Jayant OB',
  'WCL-DHOPTALA': 'Dhoptala OB 2nd',
  'WCL-GAURI': 'Gauri Pauni OB 2nd',
  'WCL-MAJRI': 'Majri OB',
  'WCL-SASTI': 'Sasti OB',
};
const fields = ['employeeId','name','department','designation','category','reportingTo','contact','email','status'];
const additionalEditableFields=['aFormNo','leavingDate','workingHours','accommodation','messPlan','weeklyOff','salaryScheme','skill','monthlyGrossSalary','fixedSalary','accountNo','bankName','ifscCode','branch'];
// Why a line is removed (owner, 23 Nov 2026: an employee is deleted only in HR Pulse). A person who has left is not
// removed: the status is set to LEFT with the leaving date, so the history stays.
const isDate = value => /^\d{4}-\d{2}-\d{2}$/.test(value);
const fail = (message, status = 400) => Object.assign(new Error(message), {status});
const normalizeEmployeeId = value => value.replace(/^CMPL/i,'CMLL');
const employeeIdLabels = new Set(['EMPLOYEECODE','EMPLOYEEID','EMPID']);
const labelKey = label => String(label??'').toUpperCase().replace(/[^A-Z0-9]/g,'');
/* The workbook columns that hold a bank account number, and a salary scheme. The Dashboard reads the same columns
   (dashboard-data.mjs), so that it never says "no bank account" for a line whose Bank Details show one. */
export const BANK_ACCOUNT_KEYS = Object.freeze(['ACCOUNTNO','ACCOUNTNUMBER','ACNO','ACNUMBER','BANKACNO','BANKACCOUNTNO','BANKACCOUNTNUMBER']);
export const SALARY_SCHEME_KEYS = Object.freeze(['SALARYSCHEME','SALARYSCHEMENAME','SALARYSTRUCTURESCHEME','SALARYTYPE']);
const bankField = label => {
  const key=labelKey(label);
  if (['AFORMNO','AFORMNUMBER','FORMANO','FORMANUMBER'].includes(key)) return 'aFormNo';
  if (['BANKNAME','NAMEOFBANK'].includes(key)) return 'bankName';
  if (['IFSC','IFSCCODE'].includes(key)) return 'ifscCode';
  if (BANK_ACCOUNT_KEYS.includes(key)) return 'accountNo';
  if (['BRANCH','BRANCHNAME','BANKBRANCH'].includes(key)) return 'branch';
  return '';
};
/** Values used by the separate Bank Details report. */
export function reportBankDetails(data={}) {
  const result={aFormNo:String(data.aFormNo??''),bankName:String(data.bankName??''),ifscCode:String(data.ifscCode??''),accountNo:String(data.accountNo??''),branch:String(data.branch??'')};
  for (const source of Array.isArray(data.sources)?data.sources:[]) for (const pair of Array.isArray(source?.fields)?source.fields:[]) {
    if (!Array.isArray(pair)||pair.length<2) continue;
    const key=bankField(pair[0]),value=String(pair[1]??'').trim();
    if (key&&value&&!result[key]) result[key]=value;
  }
  return result;
}

/* Bank accounts (owner, 30 Dec 2026: "the old bank also should be there, but it should be inactive and new bank should be
   active"; docs/Bank-Accounts-Preview.html, "Yes, build it"): once an account no. is on record, a bank box that holds a
   value is changed only under Bank accounts (bank-accounts.mjs, the Site HR's and the RHR's OTP). A blank box is still filled
   by every route, so a first entry and a missing branch are entered as before. */
export const BANK_FIELDS = Object.freeze(['bankName','ifscCode','accountNo','branch']);
export const BANK_LOCK = 'The bank on record is changed under Bank accounts (Employee Master › Bank Details), with the Site HR\'s and the RHR\'s OTP. A blank bank box can still be filled here.';
const bankWord = value => String(value??'').replace(/\s+/g,' ').trim().toUpperCase();
/** before: the bank as shown now ({bankName,ifscCode,accountNo,branch}); changes: the same keys to write. '' or the reason. */
export function bankLockProblem(before={}, changes={}) {
  if (!bankWord(before?.accountNo)) return '';
  return BANK_FIELDS.some(field=>changes[field]!==undefined && bankWord(before[field]) && bankWord(changes[field])!==bankWord(before[field])) ? BANK_LOCK : '';
}
/** The bank boxes Edit shows read only: those that hold a value, once an account no. is on record. */
export const bankLocks = bank => bankWord(bank?.accountNo) ? Object.fromEntries(BANK_FIELDS.filter(field=>bankWord(bank?.[field])).map(field=>[field,BANK_LOCK])) : {};

const salaryLabels = new Map([
  ...SALARY_SCHEME_KEYS.map(key=>[key,'salaryScheme']),
  ['SKILL','skill'], ['SKILLS','skill'], ['SKILLCATEGORY','skill'], ['SKILLLEVEL','skill'], ['SKILLTYPE','skill'],
]);
const amountLabels = new Map([
  ['MONTHLYGROSSSALARY','monthlyGrossSalary'],
  ['FIXEDSALARY','fixedSalary'], ['NONHPCFIXEDSALARY','fixedSalary'],
]);
const baseLabels = new Set([...fields.map(labelKey), ...employeeIdLabels,
  'EMPLOYEENAME','REGION','SITE','SITEOFFICE','WORKINGHOURS','ACCOMMODATIONCATEGORY','CAMPNONCAMP','MESSPLAN','WEEKLYOFF','WEEKOFF']);
// One Joining Date column (owner, 4 Dec 2026: "I need the joining date for all Employee Master in Excel file"). The
// workbooks write it DATE OF JOINING, DOJ or JOINING DATE *, which were three half-empty columns; they are one now.
export const JOINING_DATE_KEY = 'JOININGDATE';
export const JOINING_DATE_KEYS = Object.freeze(['JOININGDATE','DATEOFJOINING','DOJ','JOINDATE','DATEJOINING','DATEOFJOIN','JOININGDT']);
const joiningDateKeys = new Set(JOINING_DATE_KEYS);
const extraColumnKey = label => {
  const key=labelKey(label);
  if (joiningDateKeys.has(key)) return JOINING_DATE_KEY;
  return baseLabels.has(key)||bankField(label)||salaryLabels.has(key)||amountLabels.has(key) ? '' : key;
};
const MONTHS = {JAN:1,FEB:2,MAR:3,APR:4,MAY:5,JUN:6,JUL:7,AUG:8,SEP:9,SEPT:9,OCT:10,NOV:11,DEC:12};
/** A joining date as DD-MM-YYYY when it can be read without guessing; else as written. */
export function joiningDateText(value) {
  const text=String(value??'').trim();
  const out=(d,m,y)=>{
    const day=Number(d),month=Number(m),year=Number(y);
    const date=new Date(Date.UTC(year,month-1,day));
    if (year<1950||year>2100||date.getUTCMonth()!==month-1||date.getUTCDate()!==day) return text;
    return `${String(day).padStart(2,'0')}-${String(month).padStart(2,'0')}-${year}`;
  };
  let match=text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ].*)?$/);
  if (match) return out(match[3],match[2],match[1]);
  match=text.match(/^(\d{1,2})[-./](\d{1,2})[-./](\d{4})$/);
  if (match) return out(match[1],match[2],match[3]);
  match=text.match(/^(\d{1,2})[-./ ]([A-Za-z]{3,9})[-./ ,]*(\d{4})$/);
  const month=match&&MONTHS[match[2].slice(0,3).toUpperCase()];
  if (month) return out(match[1],month,match[3]);
  return text;
}

/** DD-MM-YYYY (joiningDateText) as YYYY-MM-DD; anything else is no date (''). */
export function joiningDateIso(value) {
  const match=joiningDateText(value).match(/^(\d{2})-(\d{2})-(\d{4})$/);
  return match ? `${match[3]}-${match[2]}-${match[1]}` : '';
}
/** The joining date of an Employee Master line as Employee Master shows it (employeeSourceFields), for the Pulse-II feed:
    an Edit (sourceOverrides) first, then the joining form's or the Excel update's date (data.joiningDate), then the
    workbooks' DATE OF JOINING / DOJ. {date:'YYYY-MM-DD'|'', unclear}: unclear = something is written but it is not one
    date read without guessing (two different dates, or 5/1/19). */
export function registerJoiningDate({uploaded='',office='',overrides={},written=[]}={}) {
  let shown;
  for (const [key,value] of Object.entries(overrides&&typeof overrides==='object'?overrides:{})) if (joiningDateKeys.has(key)&&typeof value==='string') shown=value;
  if (shown===undefined) shown=joiningDateText(office||uploaded);
  if (!shown) shown=[...new Set((Array.isArray(written)?written:[]).map(value=>joiningDateText(value)).filter(Boolean))].join(' · ');
  const date=joiningDateIso(shown);
  return {date,unclear:Boolean(String(shown).trim())&&!date};
}

// Employee Master has one stable schema. A search result must not lose columns merely because that employee's
// workbook/source did not contain them; those values are shown as blank and can still be completed in Edit.
const employeeMasterSourceLabels = [
  'WUIN NO','BIOMETRIC PUNCH NO','EMPLOYEE AADHAR NAME',"FATHER'S NAME",'DATE OF BIRTH','GENDER',
  'PERSONAL MOBILE NO','COMPANY CODE','SITE / OFFICE CODE','SITE / OFFICE NAME','JOINING CATEGORY(OB/SITE/HO/COP)',
  'STAFF CATEGORY (MANAGEMENT, STAFF, SUPERVISOR, WORKER, DRIVER, OPERATOR, CONTRACTUAL.)',
  'EMPLOYEE TYPE(PERMANENT/CONTRACTUAL)','DATE OF JOINING','CONFIRMATION STATUS','REPORTS TO EMPLOYEE CODE',
  'HOLIDAY GROUP','SHIFT CODE','EMPLOYEE CATEGORY','LPC RATE 01-10-26','FIXED GROSS','MONTHLY CTC','ANNUAL CTC',
  'AADHAR NO','UAN NO','COLUMN 34','ESIC NO','DRIVING LICENCE NO','VTC NO','EMPLOYMENT STATUS','JOINING CATEGORY *',
  'FULL NAME *','FATHER / SPOUSE NAME *','MOBILE *','AADHAAR NO. *','PAN NO.','PERMANENT ADDRESS','JOINING DATE *',
  'EMPLOYMENT TYPE','VT CERTIFICATE NO.','PAYMENT MODE','UAN','DATA SOURCE','FORM D','DESIGNATIONS','AGE',
  'MOBILE NUMBER','EMERGENCY CONTACT NUMBER','QUALIFICATION','MARRIED / UNMARRIED','VILLAGE/ADDRES','POLICE STATION',
  'DIST','STATE','AADHAR NUMBER','UAN NUMBER','PANCARD NUMBER','VTC NUMBER','VTC DATE FROM','VTC DATE TO',
  'VTC EXPRED DATE','IME NUMBER','IME DATE','IME EXPIRED DATE','NOMINEE NAME','IDENTIFICATION MARK','LICENCE NUMBER',
  'LICENCE VALIDITY','REFERENCE NAME','SECTION ABSTRACT','CAMP / LOCAL','EMP STATUS','LEAVE PERIOD','REPORTING DATE',
  'AUTHORISED/ UNAUTHORISED','CATEGORY OF EMPLOYEE','ACCOMMONDATION TYPE','LOCAL/NON-LOCAL','DUTY HRS.','MEDICAL BOOK',
  'MEDICAL BATCH','DATE','SOURCE ROW NUMBER','SHORT NAME','FATHER NAME','VTC','VALID UPTO','DOB','DOJ','VILL','CITY',
  'PINCODE','PS','DUDHICHUA EAST OB','WORKSHOP DUDHICHUA EAST OB','PANCRD','DL NUMBER','EXPIRED','ACCOUNT',
  'CASTE/CATEGORY','ALTERNATE MOBILE','PRESENT ADDRESS','SHIFT *','RESIDENT','MEDICAL EXAMINATION DATE *','DEF',
  'DL CLASS DATE','PF ACCOUNT NO','PF DEDUCTION','ESIC ACCOUNT NO','ESIC ESTABLISHMENT CODE','ESIC APPLICABLE',
  'DL VALID UPTO','BLOOD GROUP','CANDIDATE E-MAIL *','EMERGENCY CONTACT NAME','COLUMN 68','HELPER',
  'AUTHORIZATION NUMBER','NOC OR LEFT','REMARK','A FORM','NAME OF EMPLOYEE','LAST WORKING DATE','RESIGNATION DATE',
  'MONTH','RELAY','COLUMN 44',
];

export function employeeSourceFields(data={}, joiningPay={}) {
  const salary = {salaryScheme:data.salaryScheme||data.salaryType||'',skill:data.skill||data.salarySkill||data.skillCategory||''};
  const values = new Map();
  const amounts = {monthlyGrossSalary:new Set(),fixedSalary:new Set()};
  for (const {fields} of data.sources ?? []) for (const [label,rawValue] of fields) {
    const value=rawValue.trim();
    if (!value) continue;
    const labelId=labelKey(label);
    const salaryKey=salaryLabels.get(labelId);
    const amountKey=amountLabels.get(labelId);
    const amount=amountKey&&salaryAmount(value);
    if(amount) amounts[amountKey].add(amount);
    if (salaryKey && !salary[salaryKey]) salary[salaryKey]=value;
    const key=extraColumnKey(label);
    if (!key) continue;
    if (!values.has(key)) values.set(key,new Set());
    values.get(key).add(value);
  }
  // Approved Joining Form / Update Existing Employee values are live data. Treat every saved office field like an
  // imported source column so the same details appear in Employee Master and its Excel download.
  for (const [label,rawValue] of Object.entries(data.officeData??{})) {
    const value=String(rawValue??'').trim(),key=extraColumnKey(label);
    if (!value||!key) continue;
    if (!values.has(key)) values.set(key,new Set());
    values.get(key).add(value);
  }
  // The joining form's date is live and wins over the workbooks' (DATE OF JOINING, DOJ…); dates read alike are one.
  const formJoining=joiningDateText(data.officeData?.['Joining Date *']||data.joiningDate);
  if (formJoining) values.set(JOINING_DATE_KEY,new Set([formJoining]));
  else if (values.has(JOINING_DATE_KEY)) values.set(JOINING_DATE_KEY,new Set([...values.get(JOINING_DATE_KEY)].map(joiningDateText)));
  const importedAmount=key=>amounts[key].size===1?[...amounts[key]][0]:0;
  // One read for the page, the downloads and Edit (owner, 23 Dec 2026, CMLL22921: the row showed no gross, Edit 25000):
  // the line's own, else the one workbook amount, else the joining form's, which every read carries as officeData.
  const monthlyGrossSalary=salaryAmount(data.monthlyGrossSalary)||importedAmount('monthlyGrossSalary')||salaryAmount(joiningPay?.monthlyGrossSalary)
    ||salaryAmount(data.officeData?.['Monthly Gross Salary']);
  const fixedSalary=salaryAmount(data.fixedSalary)||importedAmount('fixedSalary')||monthlyGrossSalary;
  const sourceValues=Object.fromEntries(Array.from(values,([key,entries])=>[key,Array.from(entries).join(' · ')]));
  // An Edit saved before the joining date columns were one (DATEOFJOINING, DOJ) still counts, under the one column.
  for (const [key,value] of Object.entries(data.sourceOverrides??{})) if (/^[A-Z0-9]+$/.test(key)&&typeof value==='string')
    sourceValues[joiningDateKeys.has(key)?JOINING_DATE_KEY:key]=value;
  return {
    monthlyGrossSalary:monthlyGrossSalary||null,
    fixedSalary:fixedSalary?Math.round(fixedSalary):null,
    ...displaySalaryClassification(salary.salaryScheme||joiningPay?.scheme,salary.skill||joiningPay?.skill,data.category),
    sourceValues,
  };
}

function employeeSourceColumns(labels) {
  const columns = new Map();
  // The tabs' own columns are always there, so a value uploaded for one has somewhere to show.
  for (const label of [...employeeMasterSourceLabels,...labels,...PERSONAL_LABELS,...POSTING_LABELS,...PAY_LABELS,...BANK_LABELS]) {
    const key=extraColumnKey(label);
    // Named as Update Existing Employee names it, so it sits in Job & Posting Details.
    if (key && !columns.has(key)) columns.set(key,key===JOINING_DATE_KEY?'JOINING DATE *':label.trim());
  }
  // One column for one detail (employee-master-columns.mjs): the headings of one detail are one column, with its tab.
  return mergeSourceColumns(Array.from(columns,([key,label])=>({key,label})));
}

/** employeeSourceFields as Employee Master shows it: the merged columns, how many values a line holds for one
    (sourceMulti), and `fallback` for the line's own Contact and Email where they are blank. */
function shownSourceFields(data={}, joiningPay={}) {
  const shown=employeeSourceFields(data,joiningPay);
  const {values,multi,fallback}=mergeSourceValues(shown.sourceValues,data?.sourceOverrides,joiningDateText);
  return {...shown,sourceValues:values,...(Object.keys(multi).length?{sourceMulti:multi}:{}),fallback};
}
const withShown = (row,data,joiningPay) => {
  const {fallback,...shown}=shownSourceFields(data,joiningPay);
  return {...row,...shown,...(!row.contact&&fallback.contact?{contact:fallback.contact}:{}),...(!row.email&&fallback.email?{email:fallback.email}:{})};
};

const sourceLabels = rows => rows.flatMap(row=>[
  ...(row.data?.sources??[]).flatMap(source=>(source?.fields??[]).map(([label])=>label)),
  ...Object.keys(row.data?.officeData??{}),
]);

function parseBankRows(rows) {
  if (!Array.isArray(rows)||!rows.length||rows.length>10000) throw fail('Import 1–10,000 bank detail rows at a time.');
  const seen=new Set();
  return rows.map((row,index)=>{
    const employeeId=String(row?.employeeId??'').trim(),number=employeeNumber(employeeId);
    if (!number) throw fail(`Bank Details row ${index+2}: enter a valid Employee ID.`);
    if (seen.has(number)) throw fail(`Bank Details row ${index+2}: Employee ID ${employeeId} appears more than once.`);
    seen.add(number);
    const clean=(key,max)=>{const value=String(row?.[key]??'').trim();if(value.length>max||value.includes('\0'))throw fail(`Bank Details row ${index+2}: invalid ${key}.`);return value;};
    const aFormNo=clean('aFormNo',100),bankName=clean('bankName',200),ifscCode=clean('ifscCode',11).toUpperCase(),accountNo=clean('accountNo',30),branch=clean('branch',200),name=clean('name',300);
    if(ifscCode&&!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(ifscCode))throw fail(`Bank Details row ${index+2}: IFSC Code must contain 11 valid characters.`);
    if(accountNo&&!/^[0-9]{1,30}$/.test(accountNo))throw fail(`Bank Details row ${index+2}: Account No must contain digits only.`);
    return {row:index+2,employeeId,number,aFormNo,name,bankName,ifscCode,accountNo,branch};
  });
}

async function access(db, profile) {
  const menus = grantedMenus(profile);
  if (!menus.has('Master Configuration') || !menus.has('Employee Master')) {
    throw fail('Master Configuration and Employee Master access are required.', 403);
  }
  return siteIds(db, profile);
}

async function availableSites(db, scope) {
  const result = await db.query(`SELECT id,code FROM hr_records WHERE kind='sites' AND status='ACTIVE'
    AND code=ANY($1) AND ($2::uuid[] IS NULL OR id=ANY($2)) ORDER BY code`, [Object.keys(siteNames),scope]);
  return result.rows;
}

/** Every active site of the login, for a joined employee's Site / Office (the seven mines, the offices, Lalpeth…). */
async function formSites(db, scope) {
  const result = await db.query(`SELECT code,name FROM hr_records WHERE kind='sites' AND status='ACTIVE' AND code<>''
    AND ($1::uuid[] IS NULL OR id=ANY($1)) ORDER BY name`, [scope]);
  return result.rows.map(({code,name})=>({code,label:siteNames[code]||name}));
}

function parseChanges(input, allowed, messMaster=null) {
  if (!Number.isInteger(input.version) || input.version < 1 || !input.changes ||
      typeof input.changes !== 'object' || Array.isArray(input.changes)) throw fail('Invalid employee changes.');
  const changes = {};
  for (const [key,value] of Object.entries(input.changes)) {
    if ((!fields.includes(key) && !additionalEditableFields.includes(key) && key!=='siteCode') || typeof value!=='string' || value.length>1000 || value.includes('\0')) {
      throw fail('Invalid employee field or value.');
    }
    changes[key] = key==='employeeId' ? normalizeEmployeeId(value.trim()) : value.trim();
  }
  const sourceChanges={};
  if (input.sourceChanges!==undefined) {
    if (!input.sourceChanges||typeof input.sourceChanges!=='object'||Array.isArray(input.sourceChanges)||Object.keys(input.sourceChanges).length>300) throw fail('Invalid Employee Master source changes.');
    for (const [key,value] of Object.entries(input.sourceChanges)) {
      if (!/^[A-Z0-9]{1,200}$/.test(key)||typeof value!=='string'||value.length>6000||value.includes('\0')) throw fail('Invalid Employee Master source field or value.');
      sourceChanges[key]=value.trim();
    }
  }
  if (!Object.keys(changes).length&&!Object.keys(sourceChanges).length) throw fail('Make a change before saving.');
  if (changes.name==='') throw fail('Name is required.');
  // The seven mines for an Excel line (availableSites); a joined employee's form may be at any active site (offices, Lalpeth).
  if (changes.siteCode!==undefined && !/^[A-Za-z0-9_-]{1,40}$/.test(changes.siteCode)) throw fail('Select a valid site.');
  if (changes.leavingDate && !isDate(changes.leavingDate)) throw fail('Leaving date must be a date.');
  // Working Hours of a register line (owner, 28 Nov 2026): one of Working Hour Master's hours, or blank.
  if (changes.workingHours!==undefined) { if (workingHoursProblem(changes.workingHours,allowed)) throw fail(workingHoursProblem(changes.workingHours,allowed)); changes.workingHours = normalizeWorkingHours(changes.workingHours,allowed); }
  // Camp / Non-Camp (owner, 2 Dec 2026): decides the Mess Master's food deduction in salary (mess-rule.mjs).
  if (changes.accommodation!==undefined) {
    const value=accommodationValue(changes.accommodation);
    if (value===null) throw fail('Camp / Non-Camp must be Camp, Non-Camp or blank.');
    changes.accommodation=value;
  }
  // Weekly Off (owner, 2 Dec 2026): any day of the week, or blank. The register marks it WO and a weekly off worked earns a C-off (comp-off.mjs).
  if (changes.weeklyOff!==undefined) {
    const value=weeklyOffValue(changes.weeklyOff);
    if (value===null) throw fail('Weekly Off must be a day of the week (Sunday to Saturday) or blank.');
    changes.weeklyOff=value;
  }
  // Mess Plan (owner, 2 Dec 2026): a plan of the Mess Master, for the mess-plan sites (Jayant, Dudhichua).
  if (changes.messPlan!==undefined) {
    const value=messPlanValue(changes.messPlan,messMaster);
    if (value===null) throw fail('Mess Plan must be a plan of the Mess Master, or blank.');
    changes.messPlan=value;
  }
  return {changes,sourceChanges};
}

function parseRow(row, index) {
  const invalid = () => fail(`Invalid employee import data at row ${index + 1}.`);
  if (!row || typeof row !== 'object' || !/^[a-f0-9]{64}$/.test(row.key) ||
      !Object.hasOwn(siteNames, row.siteCode) || typeof row.name !== 'string' || !row.name.trim()) {
    throw invalid();
  }
  const data = {};
  for (const field of fields) {
    if (typeof row[field] !== 'string' || row[field].length > 1000) throw invalid();
    data[field] = field==='employeeId' ? normalizeEmployeeId(row[field]) : row[field];
  }
  if (!Array.isArray(row.sources) || !row.sources.length || row.sources.length > 30) throw invalid();
  data.sources = row.sources.map(source => {
    if (!source || typeof source.label !== 'string' || source.label.length > 300 ||
        !Array.isArray(source.fields) || source.fields.length > 140) throw invalid();
    if (source.fields.some(pair => !Array.isArray(pair) || pair.length !== 2 ||
        typeof pair[0] !== 'string' || pair[0].length > 200 ||
        typeof pair[1] !== 'string' || pair[1].length > 6000)) throw invalid();
    return {label:source.label, fields:source.fields};
  });
  return {key:row.key, siteCode:row.siteCode, data};
}

// Employee Master lists every employee (owner, 28 Nov 2026: a new employee went to "existing employee", not to
// Employee Master). The imported lines stay as they are; an employee who joined through HR Pulse (the joining form:
// Active, Approved or Inactive) is listed with them, read from the joining record, never copied. One line per
// employee number: a joined employee whose number an imported line already holds is that line.
// The number is read as employeeNumber() does (CMPL123 = CMLL123 = 123), written out here so that the page does not
// depend on the database function of the change list.
export const numberSql = value => `(CASE WHEN regexp_replace(upper(coalesce(${value},'')),'[[:space:]/-]','','g') ~ '^(CMPL|CMLL)?[0-9]{1,9}$'
  THEN ltrim(regexp_replace(regexp_replace(upper(coalesce(${value},'')),'[[:space:]/-]','','g'),'^(CMPL|CMLL)',''),'0') ELSE '' END)`;
const office = key => `e.data->'officeData'->>'${key}'`;
export const joinedData = (includeGross=false) => `jsonb_build_object(
  'employeeId',e.code,'name',e.name,
  'department',COALESCE(dep.name,${office('Department *')},${office('Department')},''),
  'designation',COALESCE(NULLIF(e.data->>'designationTitle',''),des.name,${office('Designation *')},''),
  'category',COALESCE(NULLIF(${office('Employee Category')},''),e.data->>'category',''),
  'reportingTo',COALESCE(NULLIF(e.data->>'reportingManagerName',''),${office('Reporting To')},''),
  'contact',COALESCE(NULLIF(${office('Mobile *')},''),e.data->>'mobile',''),
  'email',COALESCE(NULLIF(${office('Candidate E-mail *')},''),e.data->>'email',''),
  'status',CASE WHEN e.status='INACTIVE' THEN 'LEFT' ELSE 'ACTIVE' END,
  'leavingDate',COALESCE(e.data->>'leavingDate',''),
  'joiningDate',COALESCE(NULLIF(${office('Joining Date *')},''),e.data->>'joiningDate',''),
  'salaryScheme',COALESCE(NULLIF(${office('Salary Structure /Scheme')},''),${office('Salary Type')},''),
  'skill',COALESCE(${office('Skill Category')},''),
  ${includeGross?`'monthlyGrossSalary',${office('Monthly Gross Salary')},`:''}
  'workingHours',COALESCE(${office('Working Hours *')},''),
  'weeklyOff',COALESCE(${office('Weekly Off')},''),
  'accommodation',COALESCE(${office('Accommodation Category')},''),
  'messPlan',COALESCE(${office('Mess Plan')},''),
  'officeData',COALESCE(e.data->'officeData','{}'::jsonb),
  'aFormNo',COALESCE(${office('A-Form No.')},''),'bankName',COALESCE(${office('Bank Name')},''),'ifscCode',COALESCE(${office('IFSC Code')},''),
  'accountNo',COALESCE(NULLIF(${office('New Account No')},''),${office('Bank Account No')},''),'branch',COALESCE(${office('Branch Name')},''))`;
export const joinedFrom = `FROM hr_records e
  LEFT JOIN hr_records s ON s.kind='sites' AND s.id::text=e.data->>'siteId'
  LEFT JOIN hr_records dep ON dep.kind='departments' AND dep.id::text=e.data->>'departmentId'
  LEFT JOIN hr_records des ON des.kind='designations' AND des.id::text=e.data->>'designationId'
  WHERE e.kind='employees' AND e.status IN ('ACTIVE','APPROVED','INACTIVE')`;

/* One person, one record to edit (owner, 17 Dec 2026, Bansh Kumar Patel of Dudhichua OB East: the list showed CMPL18535 from
   his joining form, View and Edit the old Excel line's CMLL18535, and an Edit seemed to save nothing; he chose "Option 1").
   An Employee Master line whose number a joined employee of the same site holds is listed with the joining form's
   details (registerLines). On such a line:
   - View and Edit show what the list shows: the joining form's details, the Excel line's where the form has none;
   - Edit and Update from Excel save JOINED_WRITES on the joining form, as Update Existing Employee saves them
     (service.mjs writeEmployeeDetails: its checks, its audit, Pulse-II's change feed);
   - JOINED_LOCKS that the joining form holds are changed only where the form is kept (Update Existing Employee, an
     Employee Transfer, the exit); one the form leaves blank is the Excel line's and is edited here as before;
   - every other field (Weekly Off, Gross and Fixed Salary, the workbook columns) stays on the Excel line, which the list
     shows anyway;
   - a blank of the joining form never hides a value the Excel line holds. */
export const JOINED_WRITES = Object.freeze({
  name:'Full Name *',department:'Department *',designation:'Designation *',category:'Employee Category',reportingTo:'Reporting To',
  contact:'Mobile *',email:'Candidate E-mail *',workingHours:'Working Hours *',aFormNo:'A-Form No.',
  bankName:'Bank Name',ifscCode:'IFSC Code',branch:'Branch Name',accountNo:'New Account No',
});
export const JOINED_LOCKS = Object.freeze({
  employeeId:'The Employee ID is the joining form\'s Employee Code, which cannot be changed.',
  status:'Status of a joined employee changes through the exit, not here.',
  leavingDate:'The leaving date of a joined employee is set by the exit, not here.',
  joiningDate:'Change the joining date under Update Existing Employee.',
  salaryScheme:'Change the salary under Update Existing Employee › Salary Details.',
  skill:'Change the salary under Update Existing Employee › Salary Details.',
  accommodation:'Change Camp / Non-Camp under Update Existing Employee › Salary Details.',
  messPlan:'Change the Mess Plan under Update Existing Employee › Salary Details.',
  siteCode:'A site move of a joined employee is an Employee Transfer.',
});
/* Everything of a joined employee is edited in Employee Master (owner, 18 Dec 2026: "give this edit option enabled in
   employee master", then, shown the greyed boxes, "still unable to edit site office make everything editable in employee
   master"). Edit of a line from the joining form alone, and of an Excel line listed with a joined employee, saves on the
   joining form (service.mjs writeJoinedFromMaster):
   - JOINED_WRITES and FORM_WRITES as Update Existing Employee saves them; Salary Scheme and Skill as the form keeps them;
   - Site / Office: the form moves at once, kept as an approved Employee Transfer marked "Employee Master edit";
   - Status ACTIVE / LEFT and the leaving date: the form is closed or opened again.
   Only the Employee ID stays locked: attendance, loans, assets and Pulse-II's trip cards are all kept by the number. */
const NO_LINE = 'This employee has no Excel line in Employee Master: change it under Update Existing Employee.';
export const EDIT_LOCKS = Object.freeze({employeeId:JOINED_LOCKS.employeeId});
export const JOINING_ONLY_LOCKS = Object.freeze({...EDIT_LOCKS,fixedSalary:'The Non-HPC fixed salary of a joined employee is its Monthly Gross Salary: change that.'});
const FORM_WRITES = Object.freeze({weeklyOff:'Weekly Off',monthlyGrossSalary:'Monthly Gross Salary',accommodation:'Accommodation Category',messPlan:'Mess Plan'});
// The joining form keeps the skill as its HPC rate and the scheme as its Salary Type with the type's own words (src/salaryCalc.ts).
const SKILL_RATES = Object.freeze({A:'1341',B:'1375',C:'1409',D:'1443'});
const SCHEME_TYPES = Object.freeze({HPC:'HPC Rate (Govt daily wage)',NON:'Non-HPC (Fixed monthly salary)',SITE_STAFF:'SITE_STAFF (Non-HPC, PH not paid)'});
/** What a changed Edit field saves on the joining form: {form heading: value}, or null when the form has no place for it. */
export function formWrites(field, value) {
  if (JOINED_WRITES[field]) return {[JOINED_WRITES[field]]:value};
  if (field==='monthlyGrossSalary') {
    if (value && !salaryAmount(value)) throw fail('Monthly Gross Salary must be an amount.');
    return {[FORM_WRITES[field]]:value?String(salaryAmount(value)):''};
  }
  if (FORM_WRITES[field]) return {[FORM_WRITES[field]]:value};
  if (field==='skill') {
    const code=skillCode(value);
    if (value && !SKILL_RATES[code]) throw fail('Skill must be A, B, C or D.');
    return {'Skill Category':value?SKILL_RATES[code]:''};
  }
  if (field==='salaryScheme') {
    const type=isSiteStaffScheme(value)?'SITE_STAFF':salarySchemeCode(value)==='HPC'?'HPC':salarySchemeCode(value)==='FIX'?'NON':'';
    if (!type) throw fail('Salary Scheme must be HPC, NON-HPC or Site Staff. Any other scheme is set under Update Existing Employee › Salary Details.');
    return {'Salary Type':type,'Salary Structure /Scheme':SCHEME_TYPES[type]};
  }
  return null;
}
/** Status of a joined employee as Edit takes it: ACTIVE or LEFT. */
function formStatus(value) {
  const status=String(value??'').trim().toUpperCase();
  if (status!=='ACTIVE' && status!=='LEFT') throw fail('Status of a joined employee is ACTIVE or LEFT.');
  return status;
}
const blank = value => value===''||value===null||value===undefined;
/** The joining form's details without its blanks: they never hide what the Excel line holds. */
export const nonBlank = data => Object.fromEntries(Object.entries(data??{}).filter(([,value])=>!blank(value)));
const nonBlankSql = data => `(CASE WHEN ${data} IS NULL THEN '{}'::jsonb ELSE COALESCE((SELECT jsonb_object_agg(x.key,x.value)
  FROM jsonb_each(${data}) AS x WHERE x.value NOT IN ('""'::jsonb,'null'::jsonb)),'{}'::jsonb) END)`;
/** CMPL18535 is shown CMLL18535, as every Employee Master line already is (CMPL123 = CMLL123 = 123). */
export const displayEmployeeId = value => String(value??'').replace(/^(\s*)CMPL/i,'$1CMLL');
/** Fields of a merged line the joining form holds and only its own screens change: {field: why}. */
export const joinedLocks = joinedData => Object.fromEntries(Object.entries(JOINED_LOCKS)
  .filter(([field])=>field==='employeeId'||field==='status'||field==='siteCode'||!blank(joinedData?.[field])));
/** The joined employee each Employee Master line is listed with, as registerLines picks it: Map line id → joined. */
export async function joinedMatches(db, registerIds) {
  const ids=[...new Set((registerIds??[]).map(String))];
  if (!ids.length) return new Map();
  const rows=(await db.query(`WITH wanted AS MATERIALIZED (
      SELECT id,site_id,${numberSql("data->>'employeeId'")} AS number FROM hr_employee_master_register WHERE id::text=ANY($1::text[])
    ), live AS MATERIALIZED (
      SELECT DISTINCT ON (s.id,${numberSql('e.code')}) e.id,e.code,e.status,e.version,s.id AS site_id,${numberSql('e.code')} AS employee_number,${joinedData()} AS data
      ${joinedFrom} AND s.id IN (SELECT site_id FROM wanted) AND ${numberSql('e.code')}<>''
      ORDER BY s.id,${numberSql('e.code')},e.id
    )
    SELECT w.id::text AS register_id,l.id::text AS id,l.code,l.status,l.version,l.data
    FROM wanted w JOIN live l ON l.site_id=w.site_id AND l.employee_number=w.number`,[ids])).rows||[];
  return new Map(rows.map(row=>[row.register_id,row]));
}
/** A line's own saved details with its joined employee's laid over them, as the list merges them. */
export const mergedData = (data, joined) => joined ? {...data,...nonBlank(joined.data)} : data;
// A candidate whose vehicle trial the Driver Trainer passed (owner, 11 Dec 2026): listed with the number reserved
// for them, read from the trial form, until they join or are rejected. Only the Employee Master page asks for these
// lines: payroll, loans, leave, mess and the copy to Pulse-II never see them.
const trialField = key => `t.data->'fields'->>'${key}'`;
const trialPost = `COALESCE(NULLIF(${trialField('If PASS – recommended for')},''),${trialField('Post applied for')},t.data->>'department','')`;
// The trial form number stands for the Employee ID until the person joins (an older form may hold a number).
const trialId = `COALESCE(NULLIF(t.data->>'employeeCode',''),t.code)`;
const trialData = `jsonb_build_object(
  'employeeId',${trialId},'name',t.name,'department',${trialPost},'designation','','category',${trialPost},
  'reportingTo','','contact',COALESCE(${trialField('Mobile no.')},''),'email','',
  'status',CASE WHEN t.data->>'stage'='CLEARED' THEN 'Trial – cleared, joining pending' ELSE 'Trial – under approval' END,
  'accommodation','','messPlan','')`;
/* Read so that it stays quick however many trials were passed (owner, 12 Dec 2026: Employee Master showed "Unable to
   complete the request" for everyone once every passed trial was listed, not only those holding a number; the list
   ran past the 5 seconds). A trial form holds its documents: each form is read once, without them, and everything
   else is worked out from that small copy. The trials that already have a joining form are listed once, not looked
   up again for each candidate, and the register is asked only about a candidate who holds a number. */
const trialSets = `, trial_joined AS MATERIALIZED (
  SELECT name FROM hr_records WHERE kind='trialJoinings'
), trial_form AS MATERIALIZED (
  SELECT id,code,name,updated_at,data - ARRAY['attachments','history','docs'] AS data
  FROM hr_records WHERE kind='trialForms' AND status='ACTIVE'
), trial_pass AS MATERIALIZED (
  SELECT t.id,t.code,t.name,t.updated_at,t.data,${numberSql("t.data->>'employeeCode'")} AS number
  FROM trial_form t
  WHERE t.data->'fields'->>'Result'='PASS' AND t.code NOT IN (SELECT name FROM trial_joined)
), trial AS MATERIALIZED (
  SELECT DISTINCT ON (${trialId}) t.id,t.data->>'siteCode' AS site_key,t.name,${trialData} AS data
  FROM trial_pass t
  WHERE t.number='' OR (t.number NOT IN (SELECT employee_number FROM live)
    AND NOT EXISTS (SELECT 1 FROM hr_employee_master_register r
      WHERE hr_employee_register_visible(r.site_code,r.name,r.data)
        AND ${numberSql("r.data->>'employeeId'")}=t.number))
  ORDER BY ${trialId},t.updated_at DESC
)`;
const trialLines = `
  UNION ALL
  SELECT t.id,s.id,COALESCE(s.name,''),COALESCE(s.code,''),t.name,t.data,'trial'
  FROM trial t LEFT JOIN hr_records s ON s.kind='sites' AND s.code=t.site_key`;
export const registerLines = (withJoined,compact=false,withTrials=false) => `WITH live AS MATERIALIZED (
  SELECT DISTINCT ON (s.id,${numberSql('e.code')}) e.id,s.id AS site_id,COALESCE(s.name,'') AS site_name,
    COALESCE(s.code,'') AS site_code,e.name,${numberSql('e.code')} AS employee_number,${joinedData()} AS data
  ${joinedFrom} AND ${numberSql('e.code')}<>''
  ORDER BY s.id,${numberSql('e.code')},e.id
), imported AS ${compact?'MATERIALIZED':'NOT MATERIALIZED'} (
  SELECT r.id,r.site_id,r.site_name,r.site_code,COALESCE(NULLIF(j.data->>'name',''),r.name) AS name,
    ${compact?"(r.data-'sources')":"r.data"} || ${nonBlankSql('j.data')} AS data
  FROM hr_employee_master_register r
  LEFT JOIN live j ON j.site_id=r.site_id AND j.employee_number=${numberSql("r.data->>'employeeId'")}
  WHERE hr_employee_register_visible(r.site_code,r.name,r.data)
)${withTrials?trialSets:''}, lines AS ${compact?'MATERIALIZED':'NOT MATERIALIZED'} (
  SELECT id,site_id,site_name,site_code,name,data,'register' AS source FROM imported${withJoined?`
  UNION ALL
  SELECT j.id,j.site_id,j.site_name,j.site_code,j.name,j.data,'joining' FROM live j
  WHERE NOT EXISTS (SELECT 1 FROM hr_employee_master_register r
    WHERE hr_employee_register_visible(r.site_code,r.name,r.data)
      AND ${numberSql("r.data->>'employeeId'")}=j.employee_number)` :''}${withTrials?trialLines:''})`;

// The fields the register's own Import Excel tells one line from another by (identity in src/employeeWorkbook.ts).
const IDENTITY_FIELDS = ['employeeId','name','department','designation','category','reportingTo','contact','email','status'];

/* writeJoined(db, profile, joinedId, version, officeData): saves a joined employee's details on the joining form, as
   Update Existing Employee does (service.mjs). Without it a merged line's joining-form fields cannot be saved here. */
/* The Column Status file in Edit (26 Dec 2026: "add the same mandatory rule on Employee Master Edit also"): each mandatory box with the
   boxes of the Edit window that hold it. keys carry the red star; also (Resident for the two stay boxes) only counts as filled.
   Listed only: Edit never refuses a save for a blank one. */
export const EDIT_MANDATORY=MANDATORY_FIELDS.map(field=>{const spec=PERSON_FORM_FIELDS[field];
  // Category is the skill, one of four: the window judges it as "Still missing" does (skill: true), never by any word.
  return {label:spec.label,...(field==='category'?{skill:true}:{}),keys:[...(spec.line?[spec.line]:[]),...(spec.source||[]).map(key=>'source:'+key)],also:[...(spec.lineAlso?[spec.lineAlso]:[]),...(spec.also||[]).map(key=>'source:'+key)]};});
const LEFT_WORDS=/^(LEFT|EXITED|TERMINATED|ABSCONDED|INACTIVE|RESIGNED)$/i;
// The words of employee-status.mjs (statusWords); written here because that file reads this one through dashboard-data.mjs.
const statusWords=one=>one.status==='Leave'||one.status==='Inactive'?`${one.status} · ${one.absent} days`:one.status;
export function createEmployeeMasterRegister(pool,{readPayrollClassification=payrollClassification,writeJoined=null,employeeStatus=null}={}) {
  /* The automatic Employee Status as a column (26 Dec 2026: "add employee status column in Employee Master also"): the Dashboard's one
     reading of everybody, so the page, Serial No. 1 and the employee form never differ. Shown only: the line's Status is not changed.
     A person who left and a trial line have none. Not read in time: the column says so, never a guess. */
  const withEmployeeStatus=(rows,all)=>{
    for (const row of rows) row.employeeStatus=row.source==='trial'||LEFT_WORDS.test(String(row.status||'').trim())?'':all?(all.has(row.id)?statusWords(all.get(row.id)):''):'Not read';
    return Boolean(all);
  };
  /* The number of bank accounts as a column (owner, 30 Dec 2026: "add a column of Employee Master for the number of accounts"): the
     accounts of the Bank accounts list (hr_bank_accounts, by the list's own key: the employee number, else the line), and the bank
     on record when the list does not hold it yet (the list takes it in only when the window is opened). So a person never opened
     with a bank on record is 1, with none 0. A trial line has none. Not read: the column says so, never a guess. */
  const withBankAccounts=async rows=>{
    const keyOf=row=>{const number=employeeNumber(row.employeeId);return number?'n:'+number:'id:'+row.id;};
    const mine=rows.filter(row=>row.source!=='trial');
    for (const row of rows) row.bankAccounts='';
    if (!mine.length) return true;
    let listed;
    try {
      listed=new Map((await pool.query(`SELECT person_key,array_agg(account_no) AS numbers FROM hr_bank_accounts
        WHERE status='LISTED' AND person_key=ANY($1::text[]) GROUP BY person_key`,[[...new Set(mine.map(keyOf))]])).rows.map(row=>[row.person_key,row.numbers||[]]));
    } catch (error) {
      console.error('Bank accounts count not read:',error?.message||error);
      for (const row of mine) row.bankAccounts='Not read';
      return false;
    }
    for (const row of mine) {
      const numbers=listed.get(keyOf(row))||[],onRecord=String(row.accountNo??'').replace(/[\s-]/g,'').toUpperCase();
      row.bankAccounts=String(numbers.length+(onRecord&&!numbers.includes(onRecord)?1:0));
    }
    return true;
  };
  /* Employee Separation (owner, 30 Dec 2026: "it should highlight"): the mark of a person whose separation is in approval,
     approved (F&F pending) or done. A line opened again after a separation (rejoined, corrected) has none. Not read: no mark. */
  const withSeparations=async rows=>{
    try {
      const marks=await separationMarks(pool,[...new Set(rows.map(row=>employeeNumber(row.employeeId)).filter(Boolean))]);
      for (const row of rows) {
        const mark=marks.get(employeeNumber(row.employeeId)),left=LEFT_WORDS.test(String(row.status||'').trim());
        if (mark&&row.source!=='trial'&&(mark.status==='CLOSED')===left) row.separation=mark;
      }
    } catch (error) { console.error('Separation marks not read:',error?.message||error); }
  };
  return {
    async employeeMasterRegister(profile, params, grant) {
      const scope = await access(pool, profile);
      const page = Math.max(1, Math.min(10000, parseInt(params.get('page') || '1', 10) || 1));
      const search = normalizeSearchText((params.get('search') || '').slice(0, 150));
      const site = params.get('site') || '';
      // status: a chip of the page (the line's Status in upper case, '-' for none). Print/Export follows it too; the
      // Excel import's check (identity=1) never sends it.
      const status = (params.get('status') || '').trim().toUpperCase().slice(0, 80);
      const values = [scope, site, search];
      if (status) values.push(status);
      /* The Employee Status chips (26 Dec 2026: "add Leave / Inactive chip in Employee Master also"): employeeStatus=Leave|Inactive
         lists the people the kept reading calls so. Not read: the chips are not sent, and a list asked by one is refused, never guessed. */
      const awayAsked = {leave:'Leave',inactive:'Inactive'}[(params.get('employeeStatus') || '').trim().toLowerCase()] || '';
      const identityOnly = params.get('export') === '1' && params.get('identity') === '1';
      const reading = identityOnly || !employeeStatus ? null : await employeeStatus();
      const idsOf = word => [...reading].filter(([,one])=>one?.status===word).map(([id])=>String(id));
      if (awayAsked && !reading) throw fail('The Employee Status could not be read just now. Try again in a minute.',503);
      const only = awayAsked ? idsOf(awayAsked) : null;
      if (only) values.push(only);
      // joined=0: the imported lines only. The register's own Excel import asks this way, to see what it already holds.
      const lines = registerLines(params.get('joined') !== '0',params.get('export') !== '1',params.get('joined') !== '0');
      const filter = `($1::uuid[] IS NULL OR site_id=ANY($1))
        AND ($2='' OR site_code=$2)
        AND ${registerSearchSql('$3')}${status?`
        AND ${statusKeySql('data')}=$4`:''}${only?`
        AND id::text=ANY($${values.length}::text[])`:''}`;
      const selectRows = `${lines} SELECT id, site_name, site_code, data, source FROM lines
        WHERE ${filter} ORDER BY lower(name),id`;
      const siteLabel = row => row.source!=='register' ? siteNames[row.site_code] || row.site_name : row.site_name;
      // The Mess Master names the plans; read only when a line has one.
      let messMaster = null;
      const formatRows = ({rows}) => rows.map(row=>{
        const {sources:_,officeData:____,monthlyGrossSalary:__,fixedSalary:___,...data}=row.data||{};
        return {id:row.id,...data,employeeId:displayEmployeeId(data.employeeId),accommodation:accommodationLabel(data.accommodation),messPlan:messPlanLabel(data.messPlan,messMaster),...reportBankDetails(row.data),site:siteLabel(row),region:String(row.site_code||'').split('-')[0],
          ...(row.source!=='register'?{source:row.source}:{})};
      });
      /* identity=1: only what the register's own Import Excel compares a file's line with (identity in
         src/employeeWorkbook.ts). Owner, 12 Dec 2026: choosing a file showed "Unable to complete the request", because
         the import first read every saved field of every line (9,527 of them) in one statement, past the pool's
         5 seconds. Each line's data is unpacked once (jsonb_to_record) and only these fields leave the database. */
      if (params.get('export') === '1' && params.get('identity') === '1') {
        const listing=await pool.query(`${lines} SELECT l.site_name, l.site_code, l.source, COALESCE(d.name,l.name) AS name,
            d."employeeId", d.department, d.designation, d.category, d."reportingTo", d.contact, d.email, d.status
          FROM (SELECT * FROM lines WHERE ${filter}) l,
            LATERAL jsonb_to_record(l.data) AS d(${IDENTITY_FIELDS.map(key=>`"${key}" text`).join(',')})`,values);
        return {complete:true,rows:listing.rows.map(({site_name,site_code,source,...row})=>({
          ...Object.fromEntries(Object.entries(row).map(([key,value])=>[key,value??''])),site:siteLabel({site_name,site_code,source}),
        }))};
      }
      if (params.get('export') === '1') {
        const listing=await pool.query(selectRows,values);
        if (listing.rows.some(row=>row.data?.messPlan)) messMaster=await loadMessMaster(pool);
        // As the page: a fixed salary only on a Non-HPC line.
        const rows=formatRows(listing).map((row,index)=>withShown(row,listing.rows[index].data,listing.rows[index].joining_pay))
          .map(row=>salarySchemeCode(row.salaryScheme)==='FIX'?row:{...row,fixedSalary:null});
        const employeeStatusRead=withEmployeeStatus(rows,reading),bankAccountsRead=await withBankAccounts(rows);
        return {
          complete:true,employeeStatusRead,bankAccountsRead,
          rows,
          sourceColumns:employeeSourceColumns(sourceLabels(listing.rows)),
        };
      }
      const [count, listing, sites, statuses, away] = await employeeRegisterPage(pool, {
        lines,scope,site,search,status,page,pageSize,numberSql,only,away:reading?{leave:idsOf('Leave'),inactive:idsOf('Inactive')}:null,
      });
      // Every employee of the login's sites, joined ones too, whatever is searched or filtered.
      const labels = await employeeRegisterLabels(pool, {lines:registerLines(true,true),scope});
      // One entry per site: the register's own name of a site first, then a site only joined employees are at.
      const siteList = new Map();
      const rank = {register:0,joining:1,trial:2};
      for (const row of [...sites.rows].sort((a,b)=>rank[a.source]-rank[b.source])) {
        if (!siteList.has(row.site_code)) siteList.set(row.site_code,{code:row.site_code,label:siteLabel(row)});
      }
      if (listing.rows.some(row=>row.data?.messPlan)) messMaster=await loadMessMaster(pool);
      const rows = formatRows(listing).map((row,index)=>{
        const {data,joining_pay}=listing.rows[index];
        return withShown(row,data,joining_pay);
      });
      if (grant) {
        const missingBySite = new Map();
        for (const row of rows) {
          const number=employeeNumber(row.employeeId);
          if (!row.site||!number||(row.salaryScheme&&row.skill)) continue;
          if (!missingBySite.has(row.site)) missingBySite.set(row.site,[]);
          missingBySite.get(row.site).push({row,number});
        }
        await Promise.all(Array.from(missingBySite,async ([site,entries])=>{
          const payroll=await readPayrollClassification(grant,site,[...new Set(entries.map(entry=>entry.number))]);
          for (const {row,number} of entries) {
            const saved=payroll.get(number);
            if (!saved) continue;
            const actual=displaySalaryClassification(saved.scheme==='FIX'?'Non-HPC (Fixed Salary)':saved.scheme,saved.skill);
            row.salaryScheme ||= actual.salaryScheme;
            row.skill ||= actual.skill;
          }
        }));
      }
      for (const row of rows) if (salarySchemeCode(row.salaryScheme)!=='FIX') row.fixedSalary=null;
      const employeeStatusRead=withEmployeeStatus(rows,reading),bankAccountsRead=await withBankAccounts(rows);
      await withSeparations(rows);
      return {
        rows,employeeStatusRead,bankAccountsRead,
        // The page's own names too, so a column just imported shows before the kept names are read again.
        sourceColumns:employeeSourceColumns([...labels,...sourceLabels(listing.rows)]),
        total:Number(count.rows[0].total), page, pageSize,
        // The status chips (owner, 16 Dec 2026): each Status of the site and search, with its count.
        statuses:(statuses?.rows??[]).map(entry=>({key:String(entry.key),label:statusGroupLabel(String(entry.key),entry.label),count:Number(entry.count)})),
        sites:[...siteList.values()].sort((a,b)=>String(a.label).localeCompare(String(b.label))), canImport:scope===null,
        // Delete (employee-delete.mjs): the tick boxes are shown only to the RHR who may delete.
        canDelete:mayDeleteEmployee(profile),
        // The two Employee Status chips: how many of the site and search are Leave and Inactive; left out when not read.
        ...(away?{employeeStatuses:[{key:'Leave',label:'Employee Status: Leave',count:Number(away.leave)||0},{key:'Inactive',label:'Employee Status: Inactive',count:Number(away.inactive)||0}]}:{})};
    },
    async employeeMasterRegisterDetails(profile, id, edit=false) {
      const scope = await access(pool, profile);
      const projection = edit ? "name,version,site_code AS \"siteCode\",data AS edit_data" : "name,data->'sources' AS sources, data-'sources' AS fields";
      const result = await pool.query(`SELECT ${projection} FROM hr_employee_master_register
        WHERE id=$1 AND ($2::uuid[] IS NULL OR site_id=ANY($2)) AND ${isEmployeeEntry}`, [id,scope]);
      if (!result.rowCount) {
        // An employee who joined through HR Pulse is listed here from the joining record: the work details are shown,
        // and the record is edited where it is kept (Corporate / HO or OB / COAL › Update Existing Employee).
        const joined = await pool.query(`SELECT e.name,e.code,e.status,e.version,COALESCE(s.code,'') AS site_code,${joinedData(edit)} AS fields ${joinedFrom} AND e.id=$1
          AND ($2::uuid[] IS NULL OR s.id=ANY($2))`, [id,scope]);
        if (!joined.rowCount) throw fail('Employee entry not found.', 404);
        if (edit) {
          // Edit of a joined employee with no Excel line (owner, 18 Dec 2026): everything but the Employee ID is saved
          // on the joining form (formWrites, the site and the status).
          const row = joined.rows[0];
          const {officeData:_o,...fields} = row.fields??{};
          const sites = await formSites(pool,scope);
          return {name:row.name,version:row.version,siteCode:row.site_code||'',fields:{...fields,employeeId:displayEmployeeId(fields.employeeId)},
            sourceColumns:[],sourceValues:{},sites,canRemove:false,source:'joining',mandatory:EDIT_MANDATORY,
            joined:{code:displayEmployeeId(row.code),status:row.status==='INACTIVE'?'LEFT':row.status,version:row.version},locked:{...JOINING_ONLY_LOCKS,...bankLocks(fields)}};
        }
        const {aFormNo:_a,bankName:_b,ifscCode:_i,accountNo:_n,branch:_r,officeData:_o,...fields} = joined.rows[0].fields;
        return {name:joined.rows[0].name,fields:{...fields,employeeId:displayEmployeeId(fields.employeeId)},sources:[],source:'joining'};
      }
      const entry = result.rows[0];
      // The joined employee the list shows on this line (JOINED_WRITES): View and Edit show what the list shows.
      const joined = (await joinedMatches(pool,[id])).get(String(id));
      const name = joined && !blank(joined.data?.name) ? joined.data.name : entry.name;
      const joinedNote = joined ? {code:displayEmployeeId(joined.code),status:joined.status==='INACTIVE'?'LEFT':joined.status} : undefined;
      if (edit) {
        const sites = (await availableSites(pool,scope)).map(({code})=>({code,label:siteNames[code]}));
        const data = mergedData(entry.edit_data??{},joined);
        // officeData stays on the server: Aadhaar, PAN and salary of the joining form are not this dialog's.
        const {sources:_,sourceOverrides:__,officeData:___,...fields}=data;
        fields.employeeId=displayEmployeeId(fields.employeeId);
        const sourceColumns=employeeSourceColumns(sourceLabels([{data}]));
        const {sourceValues,sourceMulti,fallback,...pay}=shownSourceFields(data);
        // The salary as the list shows it: a gross the line does not hold itself is the workbook's or the joining form's.
        if(blank(fields.monthlyGrossSalary)&&pay.monthlyGrossSalary)fields.monthlyGrossSalary=String(pay.monthlyGrossSalary);
        if(blank(fields.fixedSalary)&&pay.fixedSalary&&salarySchemeCode(pay.salaryScheme)==='FIX')fields.fixedSalary=String(pay.fixedSalary);
        // The list shows a workbook's mobile or e-mail where the line's own is blank: Edit shows the same.
        if(!fields.contact&&fallback.contact)fields.contact=fallback.contact;
        if(!fields.email&&fallback.email)fields.email=fallback.email;
        return {name,version:entry.version,siteCode:entry.siteCode,fields,sourceColumns,sourceValues,...(sourceMulti?{sourceMulti}:{}),sites,canRemove:false,mandatory:EDIT_MANDATORY,
          ...(joined?{joined:{...joinedNote,version:joined.version},locked:{...EDIT_LOCKS,...bankLocks(reportBankDetails(data))}}
            :Object.keys(bankLocks(reportBankDetails(data))).length?{locked:bankLocks(reportBankDetails(data))}:{})};
      }
      const {officeData:_o,sourceOverrides:_s,...fields} = mergedData(entry.fields??{},joined);
      fields.employeeId=displayEmployeeId(fields.employeeId);
      return {name,fields,...(joinedNote?{joined:joinedNote}:{}),sources:entry.sources.map(source=>({
        ...source,
        fields:source.fields.map(([label,value])=>[
          label,employeeIdLabels.has(label.toUpperCase().replace(/[^A-Z]/g,'')) ? normalizeEmployeeId(value) : value,
        ]),
      }))};
    },
    async updateEmployeeMasterRegister(profile, id, input) {
      const scope = await access(pool, profile);
      const parsed=parseChanges(input, await loadWorkingHours(pool), input?.changes?.messPlan ? await loadMessMaster(pool) : null),{siteCode,...changes}=parsed.changes,sourceChanges=parsed.sourceChanges;
      const db = await pool.connect();
      try {
        await db.query('BEGIN');
        const result = await db.query(`SELECT version,site_id,site_code,site_name,name,data,data->>'employeeId' AS employee_id FROM hr_employee_master_register
          WHERE id=$1 AND ($2::uuid[] IS NULL OR site_id=ANY($2)) AND ${isEmployeeEntry} FOR UPDATE`, [id,scope]);
        const entry = result.rows[0];
        if (!entry) {
          // A joined employee with no Excel line (JOINING_ONLY_LOCKS): the joining form is the only record, saved as
          // Update Existing Employee saves it (its rights, site, version, checks and audit: writeJoined).
          const form = (await db.query(`SELECT e.id,e.version,COALESCE(s.code,'') AS site_code,${joinedData()} AS data ${joinedFrom} AND e.id=$1
            AND ($2::uuid[] IS NULL OR s.id=ANY($2))`, [id,scope])).rows[0];
          if (!form) throw fail('Employee entry not found.',404);
          if (form.version!==input.version) throw fail('The joining form of this employee changed while you were editing. Close and reopen Edit before saving.',409);
          if (Object.keys(sourceChanges).length) throw fail(NO_LINE,409);
          const office = {}, extra = {};
          { const lock=bankLockProblem(form.data,changes); if (lock) throw fail(lock,409); }
          if (siteCode!==undefined && siteCode!==form.site_code) extra.siteCode=siteCode;
          for (const [field,value] of Object.entries(changes)) {
            if (String(value)===String(field==='employeeId'?displayEmployeeId(form.data?.[field]):form.data?.[field]??'')) continue;
            if (field==='status') { extra.status=formStatus(value); continue; }
            if (field==='leavingDate') { extra.leavingDate=value; continue; }
            const write=JOINING_ONLY_LOCKS[field]?null:formWrites(field,value);
            if (!write) throw fail(JOINING_ONLY_LOCKS[field]??NO_LINE,409);
            Object.assign(office,write);
          }
          if (!Object.keys(office).length && !Object.keys(extra).length) throw fail('Make a change before saving.');
          if (!writeJoined) throw fail('Saving the joining form from Employee Master is not available here.',503);
          await writeJoined(db,profile,form.id,form.version,office,extra);
          await db.query('COMMIT');
          return {saved:true,joiningForm:[...Object.keys(office),...Object.keys(extra)]};
        }
        if (entry.version!==input.version) throw fail('This entry changed while you were editing. Close and reopen it before saving.',409);
        // A line listed with a joined employee (JOINED_WRITES): its joining form's details are saved on the joining form.
        const joined = (await joinedMatches(db,[id])).get(String(id));
        const joinedOffice = {}, joinedExtra = {};
        // The bank on record (as Bank Details shows it) is changed only under Bank accounts; a workbook's bank column too.
        { const shownBank=reportBankDetails(mergedData(entry.data,joined));
          const lock=bankLockProblem(shownBank,{...changes,...Object.fromEntries(Object.entries(sourceChanges).map(([key,value])=>[bankField(key),value]).filter(([field])=>BANK_FIELDS.includes(field)))});
          if (lock) throw fail(lock,409); }
        if (joined) {
          if (input.joinedVersion!==joined.version) throw fail('The joining form of this employee changed while you were editing. Close and reopen Edit before saving.',409);
          // What the form holds is saved on the form (the list shows the form's); what it leaves blank is the line's.
          const held = joinedLocks(joined.data);
          if (siteCode!==undefined && siteCode!==entry.site_code) joinedExtra.siteCode=siteCode;
          const shown = {...entry.data,...nonBlank(joined.data)};
          for (const field of Object.keys(changes)) {
            // A value sent back as the dialog showed it is no change (the dialog shows the joining form's).
            if (String(changes[field])===String(field==='employeeId'?displayEmployeeId(shown[field]):shown[field]??'')) { delete changes[field]; continue; }
            if (EDIT_LOCKS[field]) throw fail(EDIT_LOCKS[field],409);
            if (field==='status') { joinedExtra.status=formStatus(changes[field]); delete changes[field]; continue; }
            // The leaving date goes to both: the form's shows first, and a cleared one must not leave the line's showing.
            if (field==='leavingDate') { joinedExtra.leavingDate=changes[field]; continue; }
            if (JOINED_WRITES[field] || held[field]) {
              const write=formWrites(field,changes[field]);
              if (!write) throw fail(held[field],409);
              Object.assign(joinedOffice,write); delete changes[field];
            }
            // A gross the joining form holds is saved on the form too (as a Salary Increment writes both), and stays on
            // the line, whose value the list and Pulse-II's salary feed read first.
            else if (field==='monthlyGrossSalary' && !blank(joined.data?.officeData?.['Monthly Gross Salary']))
              Object.assign(joinedOffice,formWrites(field,changes[field]));
          }
          if (Object.keys(joinedOffice).length || Object.keys(joinedExtra).length) {
            if (!writeJoined) throw fail('Saving the joining form from Employee Master is not available here.',503);
            await writeJoined(db,profile,joined.id,joined.version,joinedOffice,joinedExtra);
          }
        }
        const allowedSourceKeys=new Set(employeeSourceColumns(sourceLabels([{data:mergedData(entry.data,joined)}])).map(column=>column.key));
        if (Object.keys(sourceChanges).some(key=>!allowedSourceKeys.has(key))) throw fail('One or more Employee Master columns changed. Close and reopen Edit before saving.',409);
        // One number on one line (employee-number.mjs). Only a changed ID is checked, so a line that already shares its
        // number can still be opened and corrected.
        if (changes.employeeId!==undefined && changes.employeeId!==(entry.employee_id||'')) {
          const typed = typedIdProblem(changes.employeeId);
          if (typed) throw fail(typed);
          const number = employeeNumber(changes.employeeId);
          const holders = number ? await numberHolders(db,number,{registerFilter:isEmployeeEntry,exceptRegisterId:id}) : [];
          const other = holders.find(holder=>holder.where==='Employee Master') || holders.find(holder=>!samePerson(holder.name,changes.name ?? entry.name));
          if (other) throw fail(changes.employeeId+' is already held by '+holderLine(other)+'. One number can be on one line only.',409);
        }
        const moving = siteCode!==undefined && siteCode!==entry.site_code;
        if (!moving && !Object.keys(changes).length&&!Object.keys(sourceChanges).length) {
          if (![...Object.keys(joinedOffice),...Object.keys(joinedExtra)].length) throw fail('Make a change before saving.');
          await db.query('COMMIT');
          return {saved:true,joiningForm:[...Object.keys(joinedOffice),...Object.keys(joinedExtra)]};
        }
        const destination = moving ? (await availableSites(db,scope)).find(site=>site.code===siteCode) : undefined;
        if (moving && !destination) throw fail('The selected site is outside your access or is inactive.',403);
        const site = destination ? {id:destination.id,code:destination.code,name:siteNames[destination.code]} :
          {id:entry.site_id,code:entry.site_code,name:entry.site_name};
        const patch={...changes};
        if(Object.keys(sourceChanges).length)patch.sourceOverrides={...(entry.data?.sourceOverrides??{}),...sourceChanges};
        await db.query(`UPDATE hr_employee_master_register
          SET data=data || $2::jsonb, name=COALESCE($2::jsonb->>'name',name),
            site_id=$3,site_code=$4,site_name=$5,version=version+1 WHERE id=$1`,
          [id,JSON.stringify(patch),site.id,site.code,site.name]);
        const editedFields = [...Object.keys(changes),...Object.keys(sourceChanges).map(key=>'source:'+key)];
        if (moving) editedFields.push('siteCode');
        await db.query("INSERT INTO hr_audit (actor,action,kind,record_id,detail) VALUES ($1,'UPDATE',$2,$3,$4)",
          [profile.actor,kind,id,{fields:editedFields}]);
        await db.query('COMMIT');
        return {saved:true,...([...Object.keys(joinedOffice),...Object.keys(joinedExtra)].length?{joiningForm:[...Object.keys(joinedOffice),...Object.keys(joinedExtra)]}:{})};
      } catch (error) {
        await db.query('ROLLBACK');
        throw error;
      } finally {
        db.release();
      }
    },
    /* Deleting an employee (owner, 21 Dec 2026): only with Delete on the list, by the RHR with the owners' OTP
       (employee-delete.mjs). Edit › Remove this line and Bank Details › Delete all deleted without any OTP: both are closed. */
    async removeEmployeeMasterRegister() { throw deleteOnlyHere(); },
    async deleteAllEmployeeMasterBankDetails() { throw deleteOnlyHere(); },
    async importEmployeeMasterRegister(profile, rows) {
      if (await access(pool, profile) !== null) throw fail('Import requires access to all HR sites.', 403);
      if (!Array.isArray(rows) || !rows.length || rows.length > 10000) throw fail('Import 1–10,000 employee entries at a time.');
      const entries = rows.map(parseRow);
      if (new Set(entries.map(row=>row.key)).size !== entries.length) throw fail('The import file contains duplicate entry keys.');
      const db = await pool.connect();
      try {
        await db.query('BEGIN');
        const codes = [...new Set(entries.map(row=>row.siteCode))];
        const sites = new Map((await db.query("SELECT id, code FROM hr_records WHERE kind='sites' AND code=ANY($1) AND status='ACTIVE'", [codes])).rows.map(site=>[site.code,site.id]));
        if (sites.size !== codes.length) throw fail('One or more import sites are missing from the HR site master.');
        // One number on one line (employee-number.mjs): a line whose number another line already holds, in the register
        // or earlier in this file, is not added. The same line imported again is simply "already imported".
        const present = new Map();
        for (const row of (await db.query("SELECT import_key,data->>'employeeId' AS id FROM hr_employee_master_register WHERE "+isEmployeeEntry)).rows || []) {
          const number = employeeNumber(row.id);
          if (number) (present.get(number) || present.set(number,new Set()).get(number)).add(row.import_key);
        }
        // A passed trial candidate's number is theirs until they join or are rejected: no register line takes it.
        for (const row of (await db.query("SELECT data->>'employeeCode' AS id FROM hr_records WHERE kind='trialForms' AND status='ACTIVE' AND COALESCE(data->>'employeeCode','')<>''")).rows || []) {
          const number = employeeNumber(row.id);
          if (number && !present.has(number)) present.set(number,new Set());
        }
        const kept = [], notAdded = [], inFile = new Set();
        for (const entry of entries) {
          const number = employeeNumber(entry.data.employeeId), keys = number && present.get(number);
          if (number && ((keys && !keys.has(entry.key)) || inFile.has(number))) {
            notAdded.push({employeeId:entry.data.employeeId,name:entry.data.name,site:siteNames[entry.siteCode]});
            continue;
          }
          if (number) inFile.add(number);
          kept.push(entry);
        }
        let inserted = 0;
        for (let offset = 0; offset < kept.length; offset += 500) {
          const batch = kept.slice(offset, offset+500).map(({key,siteCode,data})=>({
            id:randomUUID(),import_key:key,name:data.name,site_id:sites.get(siteCode),site_code:siteCode,site_name:siteNames[siteCode],data,
          }));
          const result = await db.query(`
            INSERT INTO hr_employee_master_register (id,import_key,site_id,site_code,site_name,name,data,created_by)
            SELECT entry.id,entry.import_key,entry.site_id,entry.site_code,entry.site_name,entry.name,entry.data,$1
            FROM jsonb_to_recordset($2::jsonb) AS entry(id uuid,import_key text,site_id uuid,site_code text,site_name text,name text,data jsonb)
            ON CONFLICT (import_key) DO NOTHING`, [profile.actor,JSON.stringify(batch)]);
          inserted += result.rowCount;
        }
        if (inserted) {
          await db.query("INSERT INTO hr_audit (actor,action,kind,detail) VALUES ($1,'IMPORT',$2,$3)", [profile.actor,kind,{inserted}]);
        }
        await db.query('COMMIT');
        return {inserted,alreadyImported:kept.length-inserted,numberOnAnotherLine:notAdded.length,notAdded:notAdded.slice(0,200)};
      } catch (error) {
        await db.query('ROLLBACK');
        throw error;
      } finally {
        db.release();
      }
    },
    async importEmployeeBankDetails(profile, rows) {
      const scope=await access(pool,profile),entries=parseBankRows(rows),db=await pool.connect();
      try{
        await db.query('BEGIN');
        const available=(await db.query(`SELECT id,name,data->>'employeeId' AS employee_id FROM hr_employee_master_register
          WHERE ($1::uuid[] IS NULL OR site_id=ANY($1)) AND ${isEmployeeEntry} FOR UPDATE`,[scope])).rows;
        const byNumber=new Map();
        for(const employee of available){const number=employeeNumber(employee.employee_id);if(number){const list=byNumber.get(number)||[];list.push(employee);byNumber.set(number,list);}}
        const listedWith=await joinedMatches(db,entries.flatMap(entry=>(byNumber.get(entry.number)||[]).length===1?[byNumber.get(entry.number)[0].id]:[]));
        for(const entry of entries){
          const matches=byNumber.get(entry.number)||[];
          if(!matches.length)throw fail(`Bank Details row ${entry.row}: Employee ID ${entry.employeeId} was not found in Employee Master.`,409);
          if(matches.length>1)throw fail(`Bank Details row ${entry.row}: Employee ID ${entry.employeeId} matches more than one Employee Master line.`,409);
          const employee=matches[0],listed=listedWith.get(String(employee.id));
          if(entry.name&&!samePerson(employee.name,entry.name)&&!(listed&&samePerson(listed.data?.name,entry.name)))throw fail(`Bank Details row ${entry.row}: Name does not match Employee ID ${entry.employeeId}.`,409);
          const bank={aFormNo:entry.aFormNo,bankName:entry.bankName,ifscCode:entry.ifscCode,accountNo:entry.accountNo,branch:entry.branch};
          // A bank on record is changed only under Bank accounts: the file fills blank boxes; a value sent back as saved is no change.
          { const onRecord=listed?listed.data:reportBankDetails((await db.query('SELECT data FROM hr_employee_master_register WHERE id=$1',[employee.id])).rows[0]?.data);
            if(bankLockProblem(onRecord,Object.fromEntries(Object.entries(bank).filter(([field,value])=>BANK_FIELDS.includes(field)&&value))))
              throw fail(`Bank Details row ${entry.row} (${entry.employeeId}): ${BANK_LOCK}`,409); }
          // A line listed with a joined employee shows the joining form's bank details: the file's are saved there (JOINED_WRITES).
          if(listed){
            const office=Object.fromEntries(Object.entries(bank).filter(([,value])=>value).map(([field,value])=>[JOINED_WRITES[field],value]));
            if(Object.keys(office).length){
              if(!writeJoined)throw fail('Saving the joining form from Employee Master is not available here.',503);
              try{await writeJoined(db,profile,listed.id,listed.version,office);}
              catch(error){if(error.status)error.message=`Bank Details row ${entry.row} (${entry.employeeId}, joined through HR Pulse): ${error.message}`;throw error;}
              continue;
            }
          }
          await db.query('UPDATE hr_employee_master_register SET data=data||$2::jsonb,version=version+1 WHERE id=$1',[employee.id,JSON.stringify(bank)]);
          await db.query("INSERT INTO hr_audit (actor,action,kind,record_id,detail) VALUES ($1,'BANK_IMPORT',$2,$3,$4)",[profile.actor,kind,employee.id,{fields:Object.keys(bank)}]);
        }
        await db.query('COMMIT');return {updated:entries.length};
      }catch(error){await db.query('ROLLBACK');throw error;}finally{db.release();}
    },
  };
}

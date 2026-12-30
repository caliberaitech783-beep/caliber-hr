export const EMPLOYMENT_CATEGORIES = ['Permanent','Contract','Trainee','Consultant','Probation'];
import {WORKING_HOURS_FIELD} from './working-hours.mjs';
// Office field names used by the joining form after export aliases are applied.
import {hasReferenceType} from './person-form-fields.mjs';
// PAN remains optional. Reference Type is required independently of Reference Name.
const requiredDetails = new Set([
  'Joining Category *','Employee Code','Full Name as per Aadhar','Full Name *','Father / Spouse Name *',
  'Marital Status','Mobile *','Aadhaar No. *','Present Address','Reference Type','Reference Name',
  'Emergency Contact Name','Emergency Contact Number','Department *','Sub-department *','Designation *',
  'Employee Category','Reporting To','Joining Date *','Shift *','Employment Type','Salary Type','Site / Project','PT State',
]);
/* The bank passbook (or a cancelled cheque) is mandatory at Submit for everybody (29 Dec 2026, with the Document Checklist on the screen:
   "make the bank passbook mandate while uploading"; shown docs/Bank-Passbook-Mandatory-Preview.html, "Build as shown … no bank account
   stops Submit"). It is saved under the name it always had, so every form saved before is read as before; only the words shown changed. */
export const BANK_PROOF = 'Bank proof / cancelled cheque', BANK_PROOF_LABEL = 'Bank passbook / cancelled cheque';
/* A second bank account on the joining form (owner, 30 Dec 2026: "allow a second bank account in the joining form"): optional. When
   any of its boxes is filled, all four and its own passbook are needed; it is taken into Bank accounts as Inactive once the
   employee is Active (bank-accounts.mjs joiningBankAccounts). The first account of the form stays the bank for salary. */
export const SECOND_BANK = {bankName: 'Second Bank Name', accountNo: 'Second Account No', ifsc: 'Second IFSC Code', branch: 'Second Branch Name'};
export const SECOND_BANK_PROOF = 'Second bank passbook / cancelled cheque';
/** What is wrong with the second bank account of a joining form; '' when none is entered or it is right. */
export function secondBankProblem(office = {}) {
  const of = key => String(office[key] ?? '').trim(), flat = value => value.replace(/[\s-]/g, '').toUpperCase();
  const bank = of(SECOND_BANK.bankName), account = flat(of(SECOND_BANK.accountNo)), ifsc = flat(of(SECOND_BANK.ifsc)), branch = of(SECOND_BANK.branch);
  if (!bank && !account && !ifsc && !branch) return '';
  if (bank.length < 3) return 'Second bank account: enter the bank name, or clear its boxes.';
  if (!/^\d{9,18}$/.test(account)) return 'Second bank account: the account no. is 9 to 18 digits.';
  if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(ifsc)) return 'Second bank account: the IFSC is 11 characters and its 5th is a zero, e.g. SBIN0001234.';
  if (branch.length < 2) return 'Second bank account: enter the branch.';
  if ([office['Bank Account No'], office['New Account No']].some(value => flat(String(value ?? '')) === account)) return 'Second bank account: it is the same account no. as the first bank account.';
  if (!of(SECOND_BANK_PROOF)) return 'Second bank account: upload its passbook or a cancelled cheque (Document Checklist).';
  return '';
}
/** A required detail in the words the screen shows. */
export const joiningFieldLabel = label => label === BANK_PROOF ? BANK_PROOF_LABEL : String(label || '').replace(/\s*\*$/, '');
const messPlanSites = new Set(['Jayant OB East','Jayant OB West','Dhudhichua OB West','Dhudhichua OB East']);
const filled = value => typeof value==='string'&&Boolean(value.trim());

// Legacy employee editors can update other fields even if a required field was already empty.
export const requiredEmployeeDetail = label => requiredDetails.has(label);

// Working Hours (owner, 28 Nov 2026) is asked for on every new joining. The dashboard checks employees saved before
// it existed too, so it passes {workingHours:false} and does not list each of them as missing it.
export function missingJoiningField(office = {}, {workingHours = true} = {}) {
  if(!['Single','Unmarried','Married','Divorced'].includes(office['Marital Status']))return 'Marital Status';
  const required = [...requiredDetails,...(workingHours?[WORKING_HOURS_FIELD]:[]),'Candidate photo','Aadhaar (masked display)',BANK_PROOF];
  const siteJoining = ['WCL','NCL'].includes(office['Joining Category *']);
  const driverOrOperator = ['Driver','Operator'].includes(office['Employee Category']);
  const salaryType = office['Salary Type'];
  const standard = ['STD','STDW','WC'].includes(salaryType);

  for(let index=0;index<5;index++){
    const entered=['Family Member Name','Relationship','Family Date of Birth','Contact No.','Occupation','Dependent? (Y/N)'].some(key=>String(office[key]||'').split('|')[index]?.trim());
    const aadhaar=String(office['Aadhaar Number']||'').split('|')[index]?.trim()||'';
    if(entered&&!/^\d{12}$/.test(aadhaar))return `Aadhaar Number ${index+1}`;
  }
  if(siteJoining)required.push('Identification mark');
  if(driverOrOperator){
    // The signed consent for the licence check on Parivahan is optional (owner, 24 Dec 2026: "make the consent optional not mandatory"; required from 23 Dec 2026 till then). Never ask for 'Driving licence check consent' here without his word.
    required.push('Driving licence');
    if(siteJoining)required.push('Driving Licence No.','DL Issue Date','DL Valid Upto');
  }
  if(!standard){
    required.push('Skill Category');
    required.push(messPlanSites.has(office['Site / Project'])?'Mess Plan':'Accommodation Category');
  }
  if(standard||salaryType==='NON'||salaryType==='SITE_STAFF')required.push('Monthly Gross Salary');
  return required.find(label=>label==='Reference Type'?!hasReferenceType(office[label]):!filled(office[label]));
}

// Owner, 21 Nov 2026: the employee's own Date of Birth must give an age of at least 18 years as of today's date in India.
export const MINIMUM_EMPLOYEE_AGE = 18;
const indiaDate = new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'});
export const todayInIndia = (now = new Date()) => indiaDate.format(now);
function birthParts(value) {
  const text=String(value||'').trim(),iso=text.match(/^(\d{4})-(\d{2})-(\d{2})/),local=text.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  const [y,m,d]=iso?[+iso[1],+iso[2],+iso[3]]:local?[+local[3],+local[2],+local[1]]:[];
  if(!y)return null;
  const date=new Date(Date.UTC(y,m-1,d));
  return date.getUTCFullYear()===y&&date.getUTCMonth()===m-1&&date.getUTCDate()===d?[y,m,d]:null;
}
// Returns the problem with an entered DOB, or '' when it is empty or old enough.
export function underageBirthDate(value, asOf = todayInIndia(), minYears = MINIMUM_EMPLOYEE_AGE) {
  const birth=birthParts(value);
  if(!birth)return '';
  const [ty,tm,td]=asOf.split('-').map(Number),last=new Date(Date.UTC(ty-minYears,tm,0)).getUTCDate();
  const latest=[ty-minYears,tm,Math.min(td,last)];
  const tooYoung=birth[0]!==latest[0]?birth[0]>latest[0]:birth[1]!==latest[1]?birth[1]>latest[1]:birth[2]>latest[2];
  if(!tooYoung)return '';
  return `Date of Birth: age must be at least ${minYears} years as of today (born on or before ${String(latest[2]).padStart(2,'0')}/${String(latest[1]).padStart(2,'0')}/${latest[0]})`;
}

// Owner, 21 Nov 2026: Site / Project must be the site chosen at the top of the joining form. That site is
// already checked against the login's site rights, so a matching Site / Project is within them too.
const siteKey = value => {
  const key = String(value||'').toLowerCase().replace(/\b2nd\b/g,'').replace(/[^a-z0-9]+/g,'')
    .replace(/^dh?u?d?h?ichua/,'dudhichua').replace(/^gouri/,'gauri');
  // Jayant OB is the legacy/display name for East, including restored drafts. West stays distinct.
  return {dudhichuaeastob:'dudhichuaobeast',jayantob:'jayantobeast',nagpurco:'nagpurcorporateoffice',nagpuroffice:'nagpurcorporateoffice',chandrapurho:'chandrapurheadoffice',headofficechandrapur:'chandrapurheadoffice'}[key]||key;
};
export function siteProjectMismatch(office = {}) {
  const site = String(office['Site *']||'').trim(), project = String(office['Site / Project']||'').trim();
  if(!site||!project||siteKey(site)===siteKey(project))return '';
  return `Site / Project (${project}) must be the selected site (${site})`;
}

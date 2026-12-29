export const EMPLOYMENT_CATEGORIES = ['Permanent','Contract','Trainee','Consultant','Probation'];
import {WORKING_HOURS_FIELD} from './working-hours.mjs';
// Office field names used by the joining form after export aliases are applied.
/* PAN No. and Reference Type are optional (26 Dec 2026, the Column Status file on the joining form: "PAN and Reference type optional").
   Never ask for them here again without his word. The file's other mandatory boxes that this list does not hold (Date of Birth, UAN,
   Caste, District, State, PIN, Accommodation type, Local / Non-local) are starred and listed on the screen and never stop Submit. */
const requiredDetails = new Set([
  'Joining Category *','Employee Code','Full Name as per Aadhar','Full Name *','Father / Spouse Name *',
  'Marital Status','Mobile *','Aadhaar No. *','Present Address','Reference Name',
  'Emergency Contact Name','Emergency Contact Number','Department *','Sub-department *','Designation *',
  'Employee Category','Reporting To','Joining Date *','Shift *','Employment Type','Salary Type','Site / Project','PT State',
]);
/* The bank passbook (or a cancelled cheque) is mandatory at Submit for everybody (29 Dec 2026, with the Document Checklist on the screen:
   "make the bank passbook mandate while uploading"; shown docs/Bank-Passbook-Mandatory-Preview.html, "Build as shown … no bank account
   stops Submit"). It is saved under the name it always had, so every form saved before is read as before; only the words shown changed. */
export const BANK_PROOF = 'Bank proof / cancelled cheque', BANK_PROOF_LABEL = 'Bank passbook / cancelled cheque';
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
  return required.find(label=>!filled(office[label]));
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

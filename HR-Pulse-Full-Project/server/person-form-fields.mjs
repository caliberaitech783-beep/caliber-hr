/* The boxes of the employee form on the person card (person-form.mjs), in one list for the form, for the Dashboard's
   reading of the people (dashboard-data.mjs) and for "Still missing" (driver-master.mjs).

   Asked on 26 December 2026 with "Employee Master Data: Column Status" (51 columns: 31 mandatory, 18 optional, 2
   automatic): "i need this fields to be mandate and optional as per the file … for working on this P-1"; shown
   docs/Employee-Form-Mandatory-Optional-Preview.html with twelve points and a suggested answer each, "Yes, build it".
   - Mandatory (MANDATORY_FIELDS, and the driving licence of a driver or operator): a blank one is orange, starred and
     listed under "Still missing". Waiting and OTP require complete details.
   - PAN and VTC are optional.
   - Category is the skill (Highly Skilled, Skilled, Semi-skilled, Unskilled): on an Excel line it is the line's own
     Category, which Pulse-II reads the skill from; a word that is not one of the four is shown and asked again.
   - Accommodation Type (Self / Camp) and Local / Non-local take the place of the one Resident box. Neither changes
     Camp / Non-Camp of the mess (data.accommodation). `resident` stays a field so that a change kept before still saves.
   - Age and Employee Status are automatic (employee-status.mjs) and never saved.
   No import of dashboard-data.mjs here: that file reads this one. */
import {currentWorkingHours, normalizeWorkingHours, workingHoursProblem} from './working-hours.mjs';

const fail = (message, status = 400) => { throw Object.assign(new Error(message), {status}); };
const text = value => value === null || value === undefined ? '' : String(value).trim();
export const sourceKey = label => String(label).toUpperCase().replace(/[^A-Z0-9]/g, '');
const ISO = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const plain = value => text(value).toLowerCase().replace(/[^a-z0-9+]/g, '');
/** The word of a list that a value is, whatever its capitals and spacing. */
export const listed = (list, value) => list.find(one => plain(one) === plain(value)) || '';

export const JOINING_REFERENCE_TYPES = Object.freeze(['Regional HR Manager','Supervisor','Driver']);
export const REFERENCE_TYPES = Object.freeze([...JOINING_REFERENCE_TYPES, 'Employee', 'Contractor', 'Local resident', 'Walk-in', 'Other']);
export const RESIDENT_TYPES = Object.freeze(['CAMP', 'LOCAL', 'Non-local']);
export const MARITAL_TYPES = Object.freeze(['Married', 'Unmarried']);
export const SKILL_TYPES = Object.freeze(['Highly Skilled', 'Skilled', 'Semi-skilled', 'Unskilled']);
export const ACCOMMODATION_TYPES = Object.freeze(['Self', 'Camp']);
export const LOCAL_TYPES = Object.freeze(['Local', 'Non-local']);
// The build's lists (26 Dec 2026): the file names the columns, not their choices. Change them on the owner's word.
export const CASTE_TYPES = Object.freeze(['General', 'OBC', 'SC', 'ST']);
export const POLICE_VERIFICATION_TYPES = Object.freeze(['Done', 'Applied', 'Not done']);
export const YES_NO = Object.freeze(['Yes', 'No']);
export const BLOOD_GROUPS = Object.freeze(['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-']);

/** Highly Skilled, Skilled, Semi-skilled or Unskilled, as a site's workbook may write it (SKILLED, HPC-SEMI SKILLED, UN SKILLED); else ''. */
export function skillOf(value) {
  const raw = text(value), key = raw.toUpperCase().replace(/^HPC[\s-]*/, '').replace(/^[A-D]\s*[–—-]\s*/, '').replace(/[^A-Z]/g, '');
  // The joining form keeps an HPC skill as its wage rate (Skill Category: 1341 A, 1375 B, 1409 C, 1443 D).
  const rate = {1341: 'Unskilled', 1375: 'Semi-skilled', 1409: 'Skilled', 1443: 'Highly Skilled'}[raw];
  if (rate) return rate;
  return {HIGHLYSKILLED: 'Highly Skilled', HIGHSKILLED: 'Highly Skilled', SKILLED: 'Skilled', SEMISKILLED: 'Semi-skilled', UNSKILLED: 'Unskilled', UNSKILED: 'Unskilled'}[key] || '';
}
export const maritalOf = value => /^\s*(un|single|bachelor)/i.test(text(value)) ? 'Unmarried' : /married/i.test(text(value)) ? 'Married' : '';
/** Self or Camp, also from a workbook's Resident column (CAMP, Non-Camp); a bare LOCAL says nothing of where the person stays. */
export const accommodationOf = value => /non[\s-]*camp|self|own/i.test(text(value)) ? 'Self' : /camp/i.test(text(value)) ? 'Camp' : '';
export const localOf = value => /non[\s-]*local|outside|other\s*state/i.test(text(value)) ? 'Non-local' : /local/i.test(text(value)) ? 'Local' : '';

const RESIDENT_KEYS = ['RESIDENT', 'RESIDENTTYPE', 'RESIDENTCATEGORY', 'CAMPLOCAL'];
/* label; office: the joining form's heading(s), the first is written; source: the workbook columns that hold it (the
   first is written when the line has none; own: always the first); line: the line's own detail; date; list + strict: only
   a word of the list is taken; norm: how a value on record is read; also: other columns it is read from, never written;
   officeFirst: a joining form heading whose first entry stands in; kind: how a typed value is checked. */
export const PERSON_FORM_FIELDS = Object.freeze({
  name: {label: 'Employee name', office: ['Full Name *'], line: 'name'},
  designation: {label: 'Designation', office: ['Designation *'], line: 'designation'},
  department: {label: 'Department', office: ['Department *', 'Department'], line: 'department'},
  category: {label: 'Category', office: ['Skill Level'], line: 'category', officeAlso: ['Skill Category'], list: SKILL_TYPES, strict: true, norm: skillOf},
  workingHours: {label: 'Working hours', office: ['Working Hours *'], line: 'workingHours'},
  resident: {label: 'Resident', office: ['Resident'], source: ['RESIDENT', 'RESIDENTTYPE', 'RESIDENTCATEGORY'], list: RESIDENT_TYPES, strict: true},
  joiningDate: {label: 'Date of joining', office: ['Joining Date *'], core: 'joiningDate', line: 'joiningDate', lineDate: true, source: ['JOININGDATE', 'DATEOFJOINING', 'DOJ'], date: true, kind: 'past', fillOnly: true},
  accommodation: {label: 'Accommodation type', office: ['Accommodation Type'], source: ['ACCOMMODATIONTYPE', 'ACCOMMONDATIONTYPE'], own: true, also: RESIDENT_KEYS, officeAlso: ['Resident', 'Accommodation Category'], lineAlso: 'accommodation', list: ACCOMMODATION_TYPES, strict: true, norm: accommodationOf},
  local: {label: 'Local / Non-local', office: ['Local / Non-local'], source: ['LOCALNONLOCAL'], own: true, also: RESIDENT_KEYS, officeAlso: ['Resident'], list: LOCAL_TYPES, strict: true, norm: localOf},
  fatherName: {label: 'Father\'s name', office: ['Father / Spouse Name *'], source: ['FATHERSPOUSENAME', 'FATHERSNAME', 'FATHERNAME']},
  dob: {label: 'Date of birth', office: ['Date of Birth'], source: ['DATEOFBIRTH', 'DOB'], date: true, kind: 'birth'},
  marital: {label: 'Married / Unmarried', office: ['Marital Status'], source: ['MARITALSTATUS', 'MARRIEDUNMARRIED'], list: MARITAL_TYPES, strict: true, norm: maritalOf},
  identMark: {label: 'Identification mark', office: ['Identification mark'], source: ['IDENTIFICATIONMARK', 'IDENTIFICATIONMARKS', 'IDMARK']},
  caste: {label: 'Caste category', office: ['Caste/category'], source: ['CASTECATEGORY', 'CASTE'], list: CASTE_TYPES},
  blood: {label: 'Blood group', office: ['BLOOD GROUP'], source: ['BLOODGROUP'], list: BLOOD_GROUPS},
  qualification: {label: 'Qualification', office: ['Qualification'], source: ['QUALIFICATION', 'EDUCATION']},
  mobile: {label: 'Mobile number', office: ['Mobile *'], line: 'contact', source: ['MOBILE', 'MOBILENUMBER', 'PERSONALMOBILENO'], kind: 'mobile'},
  emergency: {label: 'Emergency contact number', office: ['Emergency Contact Number'], source: ['EMERGENCYCONTACTNUMBER', 'EMERGENCYCONTACTNO', 'EMERGENCYNO', 'EMERGENCYCONTACT'], kind: 'mobile'},
  address: {label: 'Village / Address', office: ['Permanent Address'], source: ['PERMANENTADDRESS', 'VILLAGEADDRES', 'VILLAGEADDRESS', 'ADDRESS', 'VILL'], max: 200},
  policeStation: {label: 'Police station', office: ['Police Station'], source: ['POLICESTATION', 'PS']},
  policeVerification: {label: 'Police verification', office: ['Police Verification'], source: ['POLICEVERIFICATION'], list: POLICE_VERIFICATION_TYPES},
  district: {label: 'District', office: ['District'], source: ['DIST', 'DISTRICT']},
  state: {label: 'State', office: ['State'], source: ['STATE']},
  pin: {label: 'PIN code', office: ['Pincode'], source: ['PINCODE', 'PIN'], kind: 'pin'},
  aadhaar: {label: 'Aadhaar number', office: ['Aadhaar No. *'], source: ['AADHAARNO', 'AADHARNO', 'AADHARNUMBER', 'AADHAARNUMBER', 'AADHARCARDNO'], kind: 'aadhaar'},
  uan: {label: 'UAN', office: ['UAN', 'UAN No.'], source: ['UAN', 'UANNO', 'UANNUMBER']},
  pan: {label: 'PAN', office: ['PAN No.'], source: ['PANNO', 'PANCARDNUMBER', 'PAN', 'PANNUMBER', 'PANCARDNO', 'PANCRD']},
  aForm: {label: '"A" Form No.', office: ['A-Form No.'], line: 'aFormNo'},
  wuin: {label: 'WUIN', office: ['WUIN'], source: ['WUIN', 'WUINNO', 'WUINNUMBER']},
  bankName: {label: 'Bank name', office: ['Bank Name'], line: 'bankName'},
  ifscCode: {label: 'IFSC code', office: ['IFSC Code'], line: 'ifscCode'},
  branch: {label: 'Branch', office: ['Branch Name'], line: 'branch'},
  accountNo: {label: 'Account no.', office: ['New Account No', 'Bank Account No'], line: 'accountNo'},
  cspRun: {label: 'CSP run done', office: ['CSP Run Done'], source: ['CSPRUNDONE', 'CSPRUN'], list: YES_NO, strict: true},
  cspEligible: {label: 'CSP account eligible', office: ['CSP Account Eligible'], source: ['CSPACCOUNTELIGIBLE'], list: YES_NO, strict: true},
  vtcNo: {label: 'VT certificate no.', office: ['VT Certificate No.'], source: ['VTCERTIFICATENO', 'VTCNO', 'VTCNUMBER']},
  vtcFrom: {label: 'VTC date from', office: ['VTC Date From'], source: ['VTCDATEFROM'], date: true, kind: 'past'},
  vtcTill: {label: 'VTC valid upto', office: ['VTC Valid Upto'], source: ['VTCVALIDUPTO', 'VTCDATETO', 'VTCEXPREDDATE', 'VTCEXPIREDDATE'], date: true},
  imeNo: {label: 'IME number', office: ['IME Number'], source: ['IMENUMBER', 'IMENO']},
  imeDate: {label: 'IME date', office: ['Medical Examination Date'], source: ['IMEDATE', 'MEDICALEXAMINATIONDATE'], date: true, kind: 'past'},
  imeTill: {label: 'IME expired date', office: ['Medical Fitness Valid Upto'], source: ['IMEEXPIREDDATE', 'IMEEXPREDDATE', 'MEDICALFITNESSVALIDUPTO'], date: true},
  nomineeName: {label: 'Nominee name', office: ['Nominee Name'], officeFirst: 'Family Member Name', source: ['NOMINEENAME', 'NOMINEE']},
  nomineeRelation: {label: 'Nominee relation', office: ['Nominee Relation'], officeFirst: 'Relationship', source: ['NOMINEERELATION', 'NOMINEERELATIONSHIP', 'RELATIONWITHNOMINEE']},
  nomineeAadhaar: {label: 'Nominee Aadhaar number', office: ['Nominee Aadhaar Number'], source: ['NOMINEEAADHAARNUMBER', 'NOMINEEAADHARNUMBER', 'NOMINEEAADHAARNO', 'NOMINEEAADHARNO'], kind: 'aadhaar'},
  nomineeDob: {label: 'Nominee DOB', office: ['Nominee DOB'], source: ['NOMINEEDOB', 'NOMINEEDATEOFBIRTH'], date: true, kind: 'past'},
  refType: {label: 'Reference type', office: ['Reference Type'], source: ['REFERENCETYPE'], list: REFERENCE_TYPES, strict: true},
  refName: {label: 'Reference name', office: ['Reference Name'], source: ['REFERENCENAME', 'REFERENCEBY', 'REFERREDBY', 'REFERENCE']},
});

/* 31 Dec 2026 (six points of the employee form, "build this all 6 points"): the details of an employee on record that are changed
   only with a reason and the RHR's OTP. The designation was the first (29 Dec 2026); the name and the date of joining came
   with point 1. A blank date of joining is only filled, with no reason. */
export const LOCKED_FIELDS = Object.freeze(['designation', 'name', 'joiningDate']);
/** Is the date of joining possible for this date of birth? Words when not. */
export function joiningProblem(joiningDate, dob) {
  return ISO.test(text(joiningDate)) && ISO.test(text(dob)) && text(joiningDate) < yearsOn(text(dob), 18) ? 'Date of joining is before the employee was 18 years old. Check it against the date of birth.' : '';
}

/* The mandatory boxes, in the file's order. Employee ID and Name are mandatory too and always on record; the driving
   licence (number and validity) is mandatory for a driver or operator and is entered in the Update licence box. */
export const MANDATORY_FIELDS = Object.freeze(['fatherName', 'designation', 'joiningDate', 'dob', 'mobile', 'emergency', 'marital', 'address', 'district', 'state', 'pin', 'aadhaar', 'uan',
  'bankName', 'accountNo', 'ifscCode', 'branch', 'nomineeName', 'nomineeRelation', 'identMark', 'refType', 'refName', 'accommodation', 'local', 'workingHours', 'category', 'caste', 'department']);
// Employee Master import and Edit retain their existing checklist.
export const MASTER_FIELDS = Object.freeze(MANDATORY_FIELDS.filter(field => field !== 'refType'));
/** Is the box on record? Category only as one of the four skills. */
export const heldValue = (field, value) => field === 'category' ? Boolean(skillOf(value)) : Boolean(text(value));
/* Told by their last 4 characters on Telegram, and never written in the audit. */
export const SENSITIVE_FIELDS = new Set(['uan', 'pan', 'accountNo', 'ifscCode', 'aadhaar', 'nomineeAadhaar', 'mobile', 'emergency']);

/* 29 Dec 2026 (live checks): an Aadhaar number carries its own check digit (Verhoeff) and never starts with 0 or 1,
   so one mistyped digit is caught. */
const VD = [[0,1,2,3,4,5,6,7,8,9],[1,2,3,4,0,6,7,8,9,5],[2,3,4,0,1,7,8,9,5,6],[3,4,0,1,2,8,9,5,6,7],[4,0,1,2,3,9,5,6,7,8],[5,9,8,7,6,0,4,3,2,1],[6,5,9,8,7,1,0,4,3,2],[7,6,5,9,8,2,1,0,4,3],[8,7,6,5,9,3,2,1,0,4],[9,8,7,6,5,4,3,2,1,0]];
const VP = [[0,1,2,3,4,5,6,7,8,9],[1,5,7,6,2,8,3,0,9,4],[5,8,0,3,7,9,6,1,4,2],[8,9,1,6,0,4,3,5,2,7],[9,4,5,3,1,2,6,8,7,0],[4,2,8,6,5,7,3,9,0,1],[2,7,9,3,8,0,6,4,1,5],[7,0,4,6,9,1,3,2,5,8]];
export function aadhaarValid(value) {
  const digits = text(value).replace(/[\s-]/g, '');
  if (!/^[2-9]\d{11}$/.test(digits)) return false;
  let check = 0;
  [...digits].reverse().forEach((digit, index) => { check = VD[check][VP[index % 8][Number(digit)]]; });
  return check === 0;
}

const realDay = raw => ISO.test(raw) && new Date(raw + 'T00:00:00Z').toISOString().slice(0, 10) === raw;
const yearsOn = (day, years) => String(Number(day.slice(0, 4)) + years) + day.slice(4);

/** A typed box as it is kept; refuses what cannot be one. */
export function cleanPersonField(field, value, today = '', hours = currentWorkingHours()) {
  const spec = PERSON_FORM_FIELDS[field], raw = text(value).replace(/\s+/g, ' '), name = spec.label, lower = name.toLowerCase();
  if (field === 'name') { if (raw.length < 2 || raw.length > 80 || !/^\p{L}[\p{L}\p{M} .'’()\/-]*$/u.test(raw)) fail('Employee name: 2 to 80 letters, no numbers.'); return raw; }
  if (field === 'designation') { if (raw.length < 2 || raw.length > 80) fail('Choose the designation.'); return raw; }
  if (field === 'department') { if (raw.length < 2 || raw.length > 80) fail('Choose the department.'); return raw; }
  if (field === 'workingHours') { const v = normalizeWorkingHours(raw, hours); if (!v) fail(workingHoursProblem(raw, hours) || 'Choose the working hours.'); return v; }
  if (field === 'resident') { const hit = listed(RESIDENT_TYPES, raw); if (!hit) fail('Choose the resident type from the list: CAMP, LOCAL or Non-local.'); return hit; }
  if (field === 'refType') { const hit = listed(REFERENCE_TYPES, raw); if (!hit) fail('Choose the reference type from the list.'); return hit; }
  if (field === 'uan') { const v = raw.replace(/\s/g, ''); if (!/^\d{12}$/.test(v)) fail('UAN is 12 digits.'); return v; }
  if (field === 'pan') { const v = raw.replace(/\s/g, '').toUpperCase(); if (!/^[A-Z]{5}\d{4}[A-Z]$/.test(v)) fail('PAN is 5 letters, 4 digits and 1 letter, e.g. ABCPS1234K.'); return v; }
  if (field === 'ifscCode') { const v = raw.replace(/\s/g, '').toUpperCase(); if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(v)) fail('IFSC is 11 characters and its 5th is a zero, e.g. SBIN0001234.'); return v; }
  if (field === 'accountNo') { const v = raw.replace(/\s/g, ''); if (!/^\d{9,18}$/.test(v)) fail('Account no. is 9 to 18 digits.'); return v; }
  if (spec.kind === 'mobile') { const v = raw.replace(/[\s-]/g, '').replace(/^(\+?91|0)(?=\d{10}$)/, ''); if (!/^[6-9]\d{9}$/.test(v)) fail(`${name} is a 10-digit mobile number.`); return v; }
  if (spec.kind === 'pin') { const v = raw.replace(/\s/g, ''); if (!/^[1-9]\d{5}$/.test(v)) fail('PIN code is 6 digits.'); return v; }
  if (spec.kind === 'aadhaar') { const v = raw.replace(/[\s-]/g, ''); if (!/^\d{12}$/.test(v)) fail(`${name} is 12 digits.`); if (!aadhaarValid(v)) fail(`${name}: these 12 digits are not a valid Aadhaar number. Check them against the card.`); return v; }
  if (spec.date) {
    if (!realDay(raw)) fail(`${name}: enter the date.`);
    if (raw < '1930-01-01') fail(`${name}: check the year.`);
    if (spec.kind === 'birth') { if (today && raw > yearsOn(today, -18)) fail('Date of birth: the employee must be at least 18 years old.'); }
    else if (spec.kind === 'past') { if (today && raw > today) fail(`${name} cannot be after today.`); }
    else if (today && raw > yearsOn(today, 25)) fail(`${name} is more than 25 years away. Check the year.`);
    return raw;
  }
  if (spec.list) { const hit = listed(spec.list, raw); if (hit) return hit; if (spec.strict) fail(`Choose the ${lower} from the list: ${spec.list.join(', ')}.`); }
  if (raw.length > (spec.max || 80)) fail(`${name} is too long (${spec.max || 80} letters at most).`);
  if (!/[A-Za-z0-9]/.test(raw)) fail(`Enter the ${lower}.`);
  return raw;
}

/** What is wrong with one typed box, in words; '' when it can be kept (a blank box is never wrong here). The screen
    asks this as the box is typed, the server asks cleanPersonField at the save: one rule for both. */
export function fieldProblem(field, value, today = '') {
  if (!PERSON_FORM_FIELDS[field] || !text(value) || field === 'workingHours') return '';
  try { cleanPersonField(field, value, today); return ''; } catch (error) { return error.message; }
}
/* Boxes judged together: the box that is named wrong, and the box it is judged against. */
export const PAIRED_FIELDS = Object.freeze({emergency: 'mobile', vtcTill: 'vtcFrom', imeTill: 'imeDate', nomineeAadhaar: 'aadhaar'});
const phone = value => text(value).replace(/\D/g, '').slice(-10);
/** What is wrong between two boxes: {the box named wrong: words}. */
export function pairProblems(values = {}) {
  const out = {}, at = field => text(values[field]), digits = field => at(field).replace(/\D/g, '');
  if (phone(at('emergency')).length === 10 && phone(at('emergency')) === phone(at('mobile'))) out.emergency = 'Emergency contact number is the employee\'s own mobile number. Give another number.';
  if (ISO.test(at('vtcFrom')) && ISO.test(at('vtcTill')) && at('vtcTill') < at('vtcFrom')) out.vtcTill = 'VTC valid upto is before VTC date from.';
  if (ISO.test(at('imeDate')) && ISO.test(at('imeTill')) && at('imeTill') < at('imeDate')) out.imeTill = 'IME expired date is before IME date.';
  if (digits('nomineeAadhaar').length === 12 && digits('nomineeAadhaar') === digits('aadhaar')) out.nomineeAadhaar = 'Nominee Aadhaar number is the employee\'s own Aadhaar number.';
  return out;
}
/* One number, one employee (29 Dec 2026): 'stop' refuses the change, 'warn' only says it (a family can share a mobile). */
export const DUPLICATE_FIELDS = Object.freeze({aadhaar: 'stop', uan: 'stop', accountNo: 'stop', mobile: 'warn'});
/** A number as it is compared between employees. */
export const duplicateKey = (field, value) => field === 'mobile' ? phone(value) : text(value).replace(/[\s-]/g, '').toUpperCase();

export const placeholder = value => /^(?:[-.—–\s]+|n[./ ]?a\.?|nil|null|none|unknown|not (?:set|available|applicable)|pending|0+)$/i.test(text(value)) || !text(value);

// Joining stores the text entered under Others. Keep that text when reviewing an existing record.
export const hasReferenceType = value => typeof value === 'string' && !placeholder(value) &&
  !/^(?:others|select(?: reference type)?)$/i.test(value.trim()) && value.trim().length <= 80;

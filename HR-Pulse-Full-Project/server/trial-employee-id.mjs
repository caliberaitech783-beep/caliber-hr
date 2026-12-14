// A passed vehicle trial has no permanent Employee ID (owner, 12 Dec 2026; it replaces the PASS reservation of 11 Dec).
// The candidate is known by the trial form number (TF/2026-27/XXX) until the Directors approve and Site HR fills the
// joining form. A form that was already given a number before this rule keeps it.
import {trialSite} from './trial-access.mjs';
import {employeeNumber} from './employee-number.mjs';

export const trialAadhaar=fields=>String(fields?.['Aadhaar no.']||fields?.['Aadhaar No.']||fields?.['Aadhaar No. *']||'').replace(/\D/g,'');

// Sets record.siteCode (and an earlier number) before the trial form is saved. What the browser sends is not trusted.
export async function keepTrialEmployeeId(db,record){
 delete record.employeeCode;delete record.siteCode;
 if(record.fields?.Result!=='PASS')return '';
 record.siteCode=trialSite(record.site)?.code||'';
 const given=(await db.query("SELECT data->>'employeeCode' AS code FROM hr_records WHERE kind='trialForms' AND code=$1",[record.formNo])).rows?.[0]?.code;
 if(given)record.employeeCode=given;
 return given||'';
}

// The joining form of a trial keeps the number the trial was given.
export async function checkTrialEmployeeId(db,formNo,code){
 const given=(await db.query("SELECT data->>'employeeCode' AS code FROM hr_records WHERE kind='trialForms' AND code=$1",[formNo])).rows?.[0]?.code;
 if(given&&employeeNumber(given)!==employeeNumber(code))
  throw Object.assign(new Error(`This candidate's Employee ID is ${given}, given when the trial was passed. Enter ${given} as the Employee Code.`),{status:409});
}

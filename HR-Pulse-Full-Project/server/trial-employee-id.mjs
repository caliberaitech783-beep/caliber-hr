// The Employee ID of a passed vehicle trial (owner, 11 Dec 2026).
// When the Driver Trainer's result is PASS the candidate gets their number and is listed in Employee Master as
// "Trial – under approval". Nothing is copied into the register or the employees, so Pulse-II is not told and no
// attendance or salary reaches them; a rejection simply stops the line. The number stays held for their Aadhaar.
import {reserveEmployeeCode} from './employee-code.mjs';
import {employeeNumber} from './employee-number.mjs';
import {trialSite} from './trial-access.mjs';

export const trialAadhaar=fields=>String(fields?.['Aadhaar no.']||fields?.['Aadhaar No.']||fields?.['Aadhaar No. *']||'').replace(/\D/g,'');

// Sets record.employeeCode before the trial form is saved. A form sent before Aadhaar became compulsory gets none.
export async function giveTrialEmployeeId(db,record,actor){
 const aadhaar=trialAadhaar(record.fields);
 if(record.fields?.Result!=='PASS'||!/^\d{12}$/.test(aadhaar)){delete record.employeeCode;delete record.siteCode;return '';}
 const {code}=await reserveEmployeeCode(db,{aadhaar,company:record.company,actor,trialFormNo:record.formNo});
 record.employeeCode=code;record.siteCode=trialSite(record.site)?.code||'';
 return code;
}

// The joining form of a trial keeps the number the trial was given.
export async function checkTrialEmployeeId(db,formNo,code){
 const given=(await db.query("SELECT data->>'employeeCode' AS code FROM hr_records WHERE kind='trialForms' AND code=$1",[formNo])).rows?.[0]?.code;
 if(given&&employeeNumber(given)!==employeeNumber(code))
  throw Object.assign(new Error(`This candidate's Employee ID is ${given}, given when the trial was passed. Enter ${given} as the Employee Code.`),{status:409});
}

const invalid = message => Object.assign(new Error(message),{status:400});
const clean = value => String(value??'').trim();
const digits = value => clean(value).replace(/\D/g,'');
import {trialReviewStage} from './trial-review.mjs';

export function validateTrialJoining(trial, employee, office) {
  if (!trial || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(trial.id)
      || !/^TF\/\d{4}-\d{2}\/\d{3,}$/.test(trial.formNo)
      || trial.stage!=='done' || trial.result!=='PASS' || !['Driver','Operator'].includes(trial.post)
      || !Array.isArray(trial.history) || trialReviewStage(trial.history)!=='done') {
    throw invalid('A completed Driver or Operator trial with a PASS result is required.');
  }
  if (office?.['Employee Category']!==trial.post || office['Department *']!==trial.post || office['Trial Form No.']!==trial.formNo) {
    throw invalid('The joining form must match the trial form and recommended Driver or Operator post.');
  }
  const site = clean(trial.site);
  const aadhaar = digits(trial.aadhaar);
  if (aadhaar ? !/^\d{12}$/.test(aadhaar)||aadhaar!==digits(office['Aadhaar No. *'])
    : clean(trial.name).toLowerCase()!==clean(employee.name).toLowerCase()||digits(trial.mobile)!==digits(employee.mobile)||!/^\d{10}$/.test(digits(trial.mobile))) {
    throw invalid('The joining details must match the candidate on the passed trial.');
  }
  return {id:trial.id.toLowerCase(),formNo:trial.formNo,post:trial.post,site};
}

import {trialAadhaar} from './trial-employee-id.mjs';
import {trialSite} from './trial-access.mjs';
import {siteDisplayName} from './site-names.mjs';

// The browser may have its own UUID. Lock the single submitted trial by form number
// and use its real site, identity and final decisions before linking an employee.
export async function verifiedTrial(db,clearance,employee,office){
 const row=(await db.query("SELECT id,data FROM hr_records WHERE kind='trialForms' AND status='ACTIVE' AND code=$1 FOR UPDATE",[clearance.formNo])).rows[0];
 const data=row?.data,f=data?.fields||{};
 const siteName=site=>siteDisplayName(trialSite(site)?.code||site);
 if(!row||data.stage!=='CLEARED'||f.Result!=='PASS'||!Array.isArray(data.history)
    ||trialReviewStage(data.history,data.resultAt)!=='done'||siteName(data.site)!==siteName(clearance.site))
  throw Object.assign(new Error('This trial is not cleared for joining at this site.'),{status:409});
 return validateTrialJoining({
  ...clearance,id:row.id,site:data.site,stage:'done',history:data.history,result:f.Result,
  post:f['If PASS – recommended for']||f['Post applied for']||data.department,
  name:f['Name of candidate'],mobile:f['Mobile no.'],aadhaar:trialAadhaar(f)
 },employee,office);
}

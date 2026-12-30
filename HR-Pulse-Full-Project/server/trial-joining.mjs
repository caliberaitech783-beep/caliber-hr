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

// Owner, 29 Dec 2026 (Mod Akbar, TF/2026-27/276, joined as CMLL23010 through the normal joining form and still shown
// "Cleared to join"): a cleared trial is linked to its employee only by Open Step 2. A joining form filled the normal
// way wrote no link, so the trial list, Site HR's pop-up and Pulse-II never learned of the joining. This links such a
// trial by Aadhaar: a cleared, passed, unlinked trial form and the one joined employee (Active or Approved, form made
// after the trial form, linked to no trial) with the same 12-digit Aadhaar. Two employees or two trials on one
// Aadhaar are left for HR. The first run links everyone joined before it; index.mjs runs it every minute.
const AADHAAR_OF_TRIAL=`regexp_replace(COALESCE(NULLIF(t.data->'fields'->>'Aadhaar no.',''),NULLIF(t.data->'fields'->>'Aadhaar No.',''),t.data->'fields'->>'Aadhaar No. *',''),'\\D','','g')`;
const AADHAAR_OF_EMPLOYEE=`regexp_replace(COALESCE(NULLIF(e.data->'officeData'->>'Aadhaar No. *',''),e.data->'officeData'->>'Aadhaar No.',''),'\\D','','g')`;
export const LINK_JOINED_TRIALS_SQL=`WITH cleared AS (
 SELECT t.id,t.code,t.created_at,t.data,${AADHAAR_OF_TRIAL} AS aadhaar FROM hr_records t
 WHERE t.kind='trialForms' AND t.status='ACTIVE' AND t.data->>'stage'='CLEARED' AND t.data->'fields'->>'Result'='PASS'
  AND NOT EXISTS(SELECT 1 FROM hr_records j WHERE j.kind='trialJoinings' AND (j.name=t.code OR j.code=t.id::text OR j.data->>'formNo'=t.code))
), matched AS (
 SELECT c.id,c.code,c.data,e.id AS employee_id,e.code AS employee_code,e.data->>'siteId' AS site_id,
  count(*) OVER (PARTITION BY c.id) AS people,count(*) OVER (PARTITION BY e.id) AS trials
 FROM cleared c JOIN hr_records e ON e.kind='employees' AND e.status IN ('ACTIVE','APPROVED') AND e.created_at>=c.created_at
  AND ${AADHAAR_OF_EMPLOYEE}=c.aadhaar AND COALESCE(e.data->>'trialJoiningId','')=''
  AND NOT EXISTS(SELECT 1 FROM hr_records j WHERE j.kind='trialJoinings' AND j.data->>'employeeId'=e.id::text)
 WHERE length(c.aadhaar)=12
)
INSERT INTO hr_records(id,kind,code,name,data,status,created_by,updated_by)
SELECT gen_random_uuid(),'trialJoinings',m.id::text,m.code,jsonb_build_object('id',m.id::text,'formNo',m.code,'site',COALESCE(m.data->>'site',''),
  'post',COALESCE(NULLIF(m.data->'fields'->>'If PASS – recommended for',''),NULLIF(m.data->'fields'->>'Post applied for',''),m.data->>'department',''),
  'employeeId',m.employee_id::text,'employeeCode',m.employee_code,'siteId',COALESCE(m.site_id,''),'linkedBy','Aadhaar match'),'ACTIVE','system','system'
FROM matched m WHERE m.people=1 AND m.trials=1
ON CONFLICT(kind,code) DO NOTHING RETURNING name,data`;
export async function linkJoinedTrials(db){
 const {rows}=await db.query(LINK_JOINED_TRIALS_SQL);
 for(const {name,data} of rows)
  await db.query("INSERT INTO hr_audit(actor,action,kind,record_id,detail) VALUES('system','JOIN_FROM_TRIAL','employees',$1,$2)",
   [data.employeeId,{trialFormNo:name,post:data.post,employeeCode:data.employeeCode,source:'Aadhaar match'}]);
 return rows.map(({name,data})=>({formNo:name,employeeCode:data.employeeCode}));
}

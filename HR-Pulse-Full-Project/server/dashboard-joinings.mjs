// Dashboard › joining approvals and pending entries (owner, 12 Dec 2026): every joining form not yet approved, and
// every joined employee whose documents or details are missing or wrong, office by office. Read only.
import {dashboardScope} from './dashboard-scope.mjs';
import {missingJoiningFields,underageBirthDate,siteProjectMismatch} from './joining-required.mjs';
import {isDriverOrOperator} from './attendance-policy.mjs';

const text=value=>String(value??'').trim();
const requiredDocuments=['Candidate photo','Aadhaar (masked display)'];

/** Mistakes in what was typed, beside what is still missing. */
export function detailMistakes(office={}){
  const mistakes=[];
  const check=(label,pattern,say)=>{const value=text(office[label]).replace(/\s+/g,'');if(value&&!pattern.test(value))mistakes.push(say);};
  check('Aadhaar No. *',/^(\d{12}|[X*]{8}\d{4})$/i,'Aadhaar number must be 12 digits');
  check('Mobile *',/^(\+?91)?\d{10}$/,'Mobile number must be 10 digits');
  check('PAN No.',/^[A-Z]{5}\d{4}[A-Z]$/i,'PAN number is not valid');
  check('UAN',/^\d{12}$/,'UAN must be 12 digits');
  check('IFSC Code',/^[A-Z]{4}0[A-Z0-9]{6}$/i,'IFSC code is not valid');
  const young=underageBirthDate(office['Date of Birth']||office['Date of Birth *']);
  if(young)mistakes.push(young);
  const site=siteProjectMismatch(office);
  if(site)mistakes.push(site);
  return mistakes;
}

export function joiningRow(record,approval,documents){
  const office=record.office&&typeof record.office==='object'?record.office:{};
  const designation=text(office['Designation *'])||text(record.designation);
  const driverOrOperator=['Driver','Operator'].includes(office['Employee Category'])||isDriverOrOperator(designation,office['Department *']);
  const attachments=[...requiredDocuments,...(driverOrOperator?['Driving licence']:[])]
    .filter(name=>!documents.has(name)&&!(record.kept||[]).includes(name));
  const errors=[];
  if(Object.keys(office).length){
    errors.push(...missingJoiningFields(office,{workingHours:false}).filter(name=>!requiredDocuments.includes(name)&&name!=='Driving licence').map(name=>`${name} missing`));
    errors.push(...detailMistakes(office));
  }
  if(!text(office.UAN||office['UAN No.']))errors.push('UAN missing');
  if(driverOrOperator&&!text(office['VT Certificate No.']))errors.push('VTC certificate number missing');
  const steps=approval?.approval_steps||[];
  const step=approval?.state==='PENDING'?steps[approval.stage]:null;
  return {
    id:record.id,code:record.code,name:record.name,designation,department:text(office['Department *']),
    siteId:record.site_id||'',site:record.site_name||record.site_code||'No site',status:record.status,
    step:step?.label||(record.status==='PENDING'?'Approval':''),
    waitingOn:step?step.approvers||[]:[],
    submittedBy:approval?.requested_by||record.created_by||'',
    since:(record.status==='PENDING'&&approval?.created_at)||record.updated_at,
    attachments,errors,
  };
}

export function createDashboardJoinings(pool){
  return {
    async dashboardJoinings(profile){
      const scope=await dashboardScope(pool,profile);
      const records=(await pool.query(`SELECT e.id::text AS id,e.code,e.name,e.status,e.created_by,e.updated_at,
          e.data->>'siteId' AS site_id,s.code AS site_code,s.name AS site_name,
          COALESCE(e.data->'officeData',e.data->'fields','{}'::jsonb) AS office,
          e.data->>'designationTitle' AS designation,
          ARRAY(SELECT name FROM unnest($2::text[]) name WHERE e.data ? name) AS kept
        FROM hr_records e LEFT JOIN hr_records s ON s.kind='sites' AND s.id::text=e.data->>'siteId'
        WHERE e.kind='employees' AND e.status<>'INACTIVE' AND ($1::text[] IS NULL OR e.data->>'siteId'=ANY($1))
        ORDER BY lower(e.name),e.id`,[scope.ids?.map(String)??null,[...requiredDocuments,'Driving licence']])).rows;
      const ids=records.map(row=>row.id);
      const approvals=new Map((await pool.query(`SELECT record_id::text AS record_id,stage,state,approval_steps,requested_by,created_at
          FROM hr_approvals WHERE record_id::text=ANY($1) ORDER BY created_at`,[ids])).rows.map(row=>[row.record_id,row]));
      const documents=new Map();
      for(const row of (await pool.query(`SELECT data->>'employeeId' AS employee,data->>'documentType' AS type FROM hr_records
          WHERE kind='employeeDocuments' AND status='ACTIVE' AND data->>'employeeId'=ANY($1)`,[ids])).rows){
        if(!documents.has(row.employee))documents.set(row.employee,new Set());
        documents.get(row.employee).add(row.type);
      }
      const rows=records.map(record=>joiningRow(record,approvals.get(record.id),documents.get(record.id)||new Set()))
        .filter(row=>['DRAFT','PENDING','REJECTED'].includes(row.status)||row.attachments.length||row.errors.length);
      return {all:scope.all,rows};
    },
  };
}

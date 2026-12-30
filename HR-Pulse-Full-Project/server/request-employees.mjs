import {PAYROLL_SITES} from './payroll-sites.mjs';
const inactive = new Set(['LEFT','INACTIVE','RESIGNED','TERMINATED','RETIRED','DELETED']);
export const isCurrentRequestEmployee = data => !inactive.has(String(data?.status||'').trim().toUpperCase());
// The kinds whose Employee may be an Employee Master line as well as a joining record. Leave Allocation joined them on
// 6 Dec 2026: Pulse-II pays leave only from the PL balance kept in Leave Allocation (owner: "no balance = absent"),
// and nearly every employee exists only as an Employee Master line, so a balance could be entered for almost nobody
// (60 joining records against 10,985 Employee Master lines; all 98 lines HR uploaded on 20 Nov stayed drafts).
export const registerEmployeeKinds = Object.freeze(['leaveRequests','outDutyRequests','leaveAllocations']);
const number = value => {
  const clean=String(value||'').toUpperCase().replace(/[\s/-]/g,'');
  return /^(CMPL|CMLL)?[0-9]{1,9}$/.test(clean) ? clean.replace(/^(CMPL|CMLL)/,'').replace(/^0+/,'') : clean;
};

// Keep existing joining-record IDs, so their leave allocations and history stay
// attached. Imported employees otherwise use their existing register UUID.
export function mergeRequestEmployees(existing, imported) {
  const rows=existing.map(row=>({...row,kind:'requestEmployees'}));
  const keys=new Set(rows.map(row=>`${row.site_id}:${number(row.code)}`));
  for(const row of imported) {
    const code=String(row.data?.employeeId||'').trim();
    if(!code||!isCurrentRequestEmployee(row.data))continue;
    const key=`${row.site_id}:${number(code)}`;
    if(keys.has(key))continue;
    keys.add(key);
    rows.push({id:row.id,kind:'requestEmployees',code,name:row.name,site_id:row.site_id});
  }
  return rows.sort((a,b)=>a.name.localeCompare(b.name)||a.code.localeCompare(b.code));
}

export async function requestEmployeeLookups(db, scope, existing) {
  const result=await db.query(`SELECT id,name,site_id::text AS site_id,data-'sources' AS data
    FROM hr_employee_master_register
    WHERE hr_employee_register_visible(site_code,name,data)
      AND ($1::uuid[] IS NULL OR site_id=ANY($1))`,[scope]);
  return mergeRequestEmployees(existing,result.rows);
}

// Resolve an imported employee in place; displaying or requesting leave never
// creates a duplicate joining record or copies the Employee Master register.
export async function registerRequestEmployee(db,id,{lock=false}={}) {
  const result=await db.query(`SELECT r.id,r.name,r.site_id::text AS site_id,r.data-'sources' AS data,
      s.data->>'companyId' AS company_id
    FROM hr_employee_master_register r
    LEFT JOIN hr_records s ON s.id=r.site_id AND s.kind='sites'
    WHERE r.id=$1 AND hr_employee_register_visible(r.site_code,r.name,r.data)
    ${lock?'FOR UPDATE OF r':''}`,[id]);
  const row=result.rows[0];
  if(!row||!String(row.data?.employeeId||'').trim())return null;
  const data=row.data||{};
  return {id:row.id,kind:'employees',code:data.employeeId,name:row.name,
    status:isCurrentRequestEmployee(data)?'ACTIVE':'INACTIVE',
    data:{...data,siteId:row.site_id,companyId:row.company_id||'',
      department:String(data.department||''),designationTitle:String(data.designation||''),
      reportingManagerName:String(data.reportingTo||'')},
  };
}

// The leave site is taken from the saved request or, for older forms, the applicant.
// Only return identification fields. Re-check the same roster on final approval.
export async function leaveHandoverRoster(db,scope,data){
  const applicant=(await db.query(`SELECT code,data->>'siteId' AS site_id FROM hr_records WHERE kind='employees' AND id=$1
    UNION ALL SELECT data->>'employeeId',site_id::text FROM hr_employee_master_register WHERE id=$1`,[data.employeeId])).rows[0];
  const siteId=data.siteId||applicant?.site_id;
  const sites=(await db.query("SELECT id,code,name FROM hr_records WHERE kind='sites' AND ($1::uuid[] IS NULL OR id=ANY($1))",[scope])).rows;
  const site=sites.find(s=>s.id===siteId);
  if(!site||!applicant)throw Object.assign(new Error('The leave employee or site could not be verified. Check the leave location.'),{status:403});
  const groups=[...PAYROLL_SITES.map(s=>s.codes),['NCL-JAYANT','NCL-JAYANT-W']];
  const codes=groups.find(g=>g.includes(site.code));
  const ids=sites.filter(s=>s.id===site.id||codes?.includes(s.code)).map(s=>s.id);
  const joined=(await db.query(`SELECT id,code,name,data->>'siteId' AS site_id,
    COALESCE(NULLIF(data->>'employmentStatus',''),data->'officeData'->>'Status') AS employment
    FROM hr_records WHERE kind='employees' AND status IN ('ACTIVE','APPROVED') AND data->>'siteId'=ANY($1::text[])`,[ids])).rows;
  const imported=(await db.query(`SELECT id,name,site_id::text AS site_id,
    jsonb_build_object('employeeId',data->>'employeeId','status',data->>'status') AS data
    FROM hr_employee_master_register WHERE site_id=ANY($1::uuid[]) AND hr_employee_register_visible(site_code,name,data)`,[ids])).rows;
  const current=status=>isCurrentRequestEmployee({status})&&!/exited|terminated|inactive|absconded/i.test(status||'');
  const people=mergeRequestEmployees(joined.filter(r=>current(r.employment)),imported.filter(r=>current(r.data.status)));
  return {site:site.name,rows:people.filter(r=>ids.includes(r.site_id)&&r.id!==data.employeeId&&number(r.code)!==number(applicant.code))
    .map(({id,code,name})=>({id,code,name}))};
}

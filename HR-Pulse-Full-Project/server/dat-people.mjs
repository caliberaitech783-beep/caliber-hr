/* Who biometric attendance can match: Employee Master lines and joined employees (owner, 16 Dec 2026, Majri OB).
   Shared by dat-import.mjs (matchIds, applyIdMaps) and dat-rectification.mjs (the machine ID map). SQL fragments only. */

/** Employee Master lines and joined employees of one site (site: a SQL uuid value), by number when numbers is given. */
export const datSitePeople = (site, numbers = '') => `SELECT e.id AS employee_id,hr_employee_number(e.data->>'employeeId') AS number,e.data->>'employeeId' AS code,e.name,
    coalesce(e.data->>'designation','') AS designation,coalesce(e.data->>'status','') AS status
  FROM hr_employee_master_register e WHERE e.site_id=${site} ${numbers ? `AND hr_employee_number(e.data->>'employeeId')=ANY(${numbers})` : ''}
  UNION ALL SELECT employee_id,number,code,name,designation,status FROM (${joinedDatPeople(numbers, `${site}::text`)}) j`;

export const joinedDatPeople = (numbers, site = '') => `SELECT j.id AS employee_id,j.data->>'siteId' AS site_id,hr_employee_number(j.code) AS number,j.code,j.name,
    coalesce(nullif(j.data->>'designationTitle',''),des.name,j.data#>>'{officeData,Designation *}',j.data#>>'{officeData,Designation}','') AS designation,
    coalesce(dep.name,j.data#>>'{officeData,Department *}',j.data#>>'{officeData,Department}','') AS department,
    coalesce(j.data#>>'{officeData,Working Hours *}','') AS working_hours,
    coalesce(j.data#>>'{officeData,A-Form No.}','') AS a_form,CASE WHEN j.status='INACTIVE' THEN 'LEFT' ELSE 'ACTIVE' END AS status
  FROM hr_records j
  LEFT JOIN hr_records dep ON dep.kind='departments' AND dep.id::text=j.data->>'departmentId'
  LEFT JOIN hr_records des ON des.kind='designations' AND des.id::text=j.data->>'designationId'
  WHERE j.kind='employees' AND j.status IN ('ACTIVE','APPROVED','INACTIVE') AND hr_employee_number(j.code)<>''
   ${numbers ? `AND hr_employee_number(j.code)=ANY(${numbers})` : ''} ${site ? `AND j.data->>'siteId'=${site}` : ''}
   AND NOT EXISTS (SELECT 1 FROM hr_employee_master_register r WHERE hr_employee_number(r.data->>'employeeId')=hr_employee_number(j.code))`;
